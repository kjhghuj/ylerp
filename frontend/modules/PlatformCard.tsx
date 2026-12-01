import { Checkbox } from '../components/ui/checkbox';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import React, { useState, useMemo } from 'react';
import { PLATFORMS, PlatformType } from '../platformConfig';
import { NumberInput } from '../components/CalcInputs';
import { Trash2 } from 'lucide-react';
import { calculateProfit, calculateLastMileFee } from './profit/calculateProfit';
import { DEFAULT_NODE_DATA, SiteLevelInputs, SERVICE_FEE_EXEMPT_CURRENCIES, type CurrencyCode, type NodeData, CURRENCY_TO_COUNTRY } from './profit/types';
import { GlobalInput } from './profit/calculateProfit';
import { translations } from '../translations';
import {
    normalizeProfitGlobalInputs,
    normalizeSiteInputs,
    normalizeStandardNodeData,
    parseCanonicalPositiveRate,
    parseCanonicalProfitNumber,
    validateCouponRevenueBudget,
    validateTiktokShippingWeight,
    type ProfitInputError,
} from './profit/profitInputNormalization';
import {
    derivePlatformCouponAmountLocal,
    derivePlatformCouponRate,
} from './profit/platformCoupon';
import { formatCurrencyAmount, roundCurrencyAmount } from './profit/currencyRounding';
import { ProfitBreakdown } from './profit/ProfitBreakdown';
import { getProfitCalculationContext } from './profit/tiktokFeePolicy';
import { TiktokShippingControls, type ShippingQuotePreview } from './profit/TiktokShippingControls';
import { getTiktokShippingRate, quoteTiktokCrossBorderShipping } from './profit/tiktokShippingRates';
import { quoteTiktokUSShipping, TiktokUSShippingError } from './profit/tiktokUSShipping';
import { quoteTiktokUSDirectShipping } from './profit/tiktokUSDirectShipping';
import { TiktokSettingsGroup } from './profit/TiktokSettingsGroup';
import { ProfitNodeTemplateActions, type NodeTemplateUpdateAction } from './profit/ProfitNodeTemplateActions';

type ProfitStrings = typeof translations['zh']['profit'];
const US_LOGISTICS_KEYS = ['usHeadFreightFee', 'usHeadFreightRatePerKg', 'usHeadFreightConfigured', 'usLocalDeliveryMode', 'usPackageLengthCm', 'usPackageWidthCm', 'usPackageHeightCm', 'usDestinationRegion', 'usShippingDate', 'usDirectCargoType', 'usDirectExtraFee'];

// Controlled values follow https://v3.shadcn.com/docs/components/select.
function NodeNumberSelect({ id, name, label, value, options, onValueChange, error }: {
    id: string; name: string; label: string; value: string;
    options: Array<[number | string, string, boolean?]>;
    onValueChange: (value: number) => void; error?: string;
}) {
    const known = options.some(([number]) => String(number) === value);
    return <Select name={name} value={known ? value : '__invalid__'} onValueChange={next => {
        const option = options.find(([number]) => String(number) === next);
        // Manual/unknown choices only explain the saved value; never coerce them to NaN.
        if (option && !option[2]) onValueChange(Number(next));
    }}>
        <SelectTrigger id={id} aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? id + '-error' : undefined}
            className={`h-auto min-h-9 w-full min-w-0 whitespace-normal px-2 text-xs [&>span]:line-clamp-none [&>span]:break-words [&>span]:text-left ${error ? 'border-destructive bg-destructive/10 text-danger' : 'border-border bg-card text-foreground'}`}>
            <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
            {!known && <SelectItem value="__invalid__" disabled>—</SelectItem>}
            {options.map(([number, text, disabled]) => <SelectItem key={number} value={String(number)} disabled={disabled} className="whitespace-normal break-words">{text}</SelectItem>)}
        </SelectContent>
    </Select>;
}

interface PlatformCardProps {
    nodeId: string;
    platform: PlatformType;
    country: string;
    nodeName?: string;
    isPricingBasis?: boolean;
    data: NodeData;
    globalInputs: GlobalInput;
    siteInputs: SiteLevelInputs;
    rateToCNY: number;
    strings: ProfitStrings;
    onUpdate: (id: string, partialData: Partial<NodeData>) => void;
    onDelete: (id: string) => void;
    onSaveTemplate: (id: string, templateName: string) => Promise<boolean> | void;
    updateTemplate?: NodeTemplateUpdateAction;
    isSavingTemplate?: boolean;
    onInputValidationChange?: (id: string, error: ProfitInputError | null) => void;
    useLocalCurrency?: boolean;
    inputErrors?: Record<string, string>;
    templateData?: unknown;
    isUpgradePreview?: boolean;
    onUpgrade?: (id: string) => void;
    onCancelUpgrade?: (id: string) => void;
}

export const PlatformCard: React.FC<PlatformCardProps> = ({
    nodeId, platform, country, nodeName, data, globalInputs, siteInputs, rateToCNY, strings, onUpdate, onDelete, onSaveTemplate, onInputValidationChange, useLocalCurrency = false, inputErrors = {}, isPricingBasis = false,
    templateData, isUpgradePreview = false, onUpgrade, onCancelUpgrade, updateTemplate, isSavingTemplate,
}) => {
    const t = strings;
    const config = PLATFORMS[platform] || PLATFORMS.other;
    const siteName = CURRENCY_TO_COUNTRY[country as CurrencyCode] || country;
    const currencyCode = country as CurrencyCode;
    const policyState = useMemo(() => {
        try { return { context: getProfitCalculationContext(platform, templateData), invalid: false }; }
        catch { return { context: { platform }, invalid: true }; }
    }, [platform, templateData]);
    const isTiktok = platform === 'tiktok' && !!policyState.context.tiktokFeePolicy;
    const isUSCrossBorder = isTiktok && country === 'USD' && policyState.context.tiktokFeePolicy?.presetProfile === 'us-cross-border';
    const useTemplateShipping = platform !== 'tiktok' || Number(data.shippingCalculationMode ?? 0) === 0;

    const [editingCNY, setEditingCNY] = useState<Record<string, string>>({});
    const [editingLocal, setEditingLocal] = useState<Record<string, string>>({});
    const [editingPlatformCouponRate, setEditingPlatformCouponRate] = useState<string | null>(null);
    const parsedRate = parseCanonicalPositiveRate(rateToCNY);
    const safeRate = parsedRate.ok ? parsedRate.value : null;
    const formatLocal = (amount: number) => formatCurrencyAmount(amount, currencyCode);

    const shippingPreview = useMemo<{ supported: boolean; quote: ShippingQuotePreview | null; error?: string }>(() => {
        if (platform === 'tiktok' && country === 'USD' && Number(data.shippingCalculationMode) === 4) {
            try {
                if (safeRate === null) return { supported: true, quote: null, error: t.errors.inputFinite };
                const node = normalizeStandardNodeData({ usDirectCargoType: data.usDirectCargoType, usDirectExtraFee: data.usDirectExtraFee });
                const weight = parseCanonicalProfitNumber(globalInputs.productWeight, { field: 'productWeight', min: 0 });
                if (!node.ok) return { supported: true, quote: null, error: t.errors.inputValidationFailed };
                if (!weight.ok) return { supported: true, quote: null, error: t.tiktok.usDirectWeightError };
                const quote = quoteTiktokUSDirectShipping(node.value, weight.value);
                if (!Number.isFinite(quote.totalFeeLocal / safeRate)) return { supported: true, quote: null, error: t.errors.inputFinite };
                return { supported: true, quote: { amountLocal: quote.totalFeeLocal,
                    amountCNY: quote.totalFeeLocal / safeRate, billableWeightGrams: quote.billableWeightGrams } };
            } catch (error) {
                return { supported: true, quote: null, error: error instanceof TiktokUSShippingError && error.issue.field === 'productWeight'
                    ? t.tiktok.usDirectWeightError : t.errors.inputValidationFailed };
            }
        }
        if (platform === 'tiktok' && country === 'USD' && Number(data.shippingCalculationMode) === 3) {
            if (safeRate === null) return { supported: false, quote: null, error: t.errors.inputFinite };
            try {
                const normalizedData = normalizeStandardNodeData(Object.fromEntries(
                    [...US_LOGISTICS_KEYS, 'lastMileFee', 'shippingCalculationMode'].map(key => [key, data[key]]),
                ));
                const weight = parseCanonicalProfitNumber(globalInputs.productWeight, { field: 'productWeight', min: 0 });
                if (!normalizedData.ok || !weight.ok) return { supported: false, quote: null, error: t.tiktok.usShippingConfigurationHint };
                const quote = quoteTiktokUSShipping(normalizedData.value, weight.value);
                if (![quote.totalFeeLocal, quote.headFreightFeeLocal, quote.localDeliveryFeeLocal].every(amount => Number.isFinite(amount / safeRate))) {
                    return { supported: false, quote: null, error: t.errors.inputFinite };
                }
                return { supported: false, quote: {
                    amountLocal: quote.totalFeeLocal, amountCNY: quote.totalFeeLocal / safeRate,
                    headFreightFeeLocal: quote.headFreightFeeLocal, headFreightFeeCNY: quote.headFreightFeeLocal / safeRate,
                    localDeliveryFeeLocal: quote.localDeliveryFeeLocal, localDeliveryFeeCNY: quote.localDeliveryFeeLocal / safeRate,
                    billableWeightGrams: quote.billableWeightGrams, isOfficialLocalQuote: quote.isOfficialLocalQuote,
                } };
            } catch (error) {
                const field = error instanceof TiktokUSShippingError ? error.issue.field : '';
                const message = field === 'usHeadFreightConfigured' ? t.tiktok.usHeadRequired
                    : field === 'usLocalDeliveryMode' ? t.tiktok.usLocalRequired
                        : field === 'usDestinationRegion' ? t.tiktok.usRegionRequired
                            : field === 'usShippingDate' ? t.tiktok.usShippingDateRequired
                                : field === 'productWeight' ? error instanceof TiktokUSShippingError && error.issue.code === 'required' ? t.tiktok.shippingWeightRequired : t.tiktok.usLiveWeightError
                                    : t.tiktok.usShippingConfigurationHint;
                return { supported: false, quote: null, error: message };
            }
        }
        const rate = platform === 'tiktok' ? getTiktokShippingRate(country) : undefined;
        if (!rate || Number(data.shippingCalculationMode) !== 1) return { supported: !!rate, quote: null };
        const weight = parseCanonicalProfitNumber(globalInputs.productWeight, { field: 'productWeight', min: 0 });
        if (!weight.ok || weight.value <= 0) return { supported: true, quote: null, error: t.tiktok.shippingWeightRequired };
        if (weight.value > rate.maxWeightGrams) return { supported: true, quote: null,
            error: t.tiktok.shippingWeightLimit.replace('{max}', String(rate.maxWeightGrams)) };
        if (safeRate === null) return { supported: true, quote: null, error: t.errors.inputFinite };
        const quote = quoteTiktokCrossBorderShipping(country, weight.value);
        return { supported: true, quote: {
            amountLocal: quote.crossBorderFeeLocal, amountCNY: quote.crossBorderFeeLocal / safeRate,
            billableWeightGrams: quote.billableWeightGrams,
        } };
    }, [platform, country, data, globalInputs.productWeight, safeRate, t]);

    const preview = useMemo(() => {
        const previewRate = parseCanonicalPositiveRate(rateToCNY);
        const normalizedData = normalizeStandardNodeData(data as unknown as Record<string, unknown>);
        const normalizedGlobal = normalizeProfitGlobalInputs(
            globalInputs as unknown as Record<string, unknown>,
            { requireIdentity: false },
        );
        const normalizedSite = normalizeSiteInputs(siteInputs as unknown as Record<string, unknown>);
        const errors: ProfitInputError[] = [
            ...(policyState.invalid ? [{ field: 'tiktokFeePolicy', code: 'invalid_enum' as const }] : []),
            ...(normalizedData.ok === false ? normalizedData.errors : []),
            ...(normalizedGlobal.ok === false ? normalizedGlobal.errors : []),
            ...(normalizedSite.ok === false ? normalizedSite.errors : []),
            ...(previewRate.ok === false ? [previewRate.error] : []),
        ];
        if (normalizedData.ok && normalizedSite.ok) {
            errors.push(...validateCouponRevenueBudget(
                normalizedData.value,
                normalizedSite.value,
                rateToCNY,
            ));
        }
        if (normalizedData.ok && normalizedGlobal.ok) {
            errors.push(...validateTiktokShippingWeight(platform, normalizedData.value, normalizedGlobal.value.productWeight, country));
        }
        if (
            normalizedData.ok === false
            || normalizedGlobal.ok === false
            || normalizedSite.ok === false
            || previewRate.ok === false
        ) {
            return { result: null, errors };
        }
        if (errors.length > 0) {
            return { result: null, errors };
        }
        try {
            return {
                result: calculateProfit(
                    normalizedData.value,
                    normalizedGlobal.value,
                    normalizedSite.value,
                    previewRate.value,
                    country as CurrencyCode,
                    policyState.context,
                ),
                errors,
            };
        } catch {
            return {
                result: null,
                errors: [...errors, { field: 'result', code: 'not_finite' as const }],
            };
        }
    }, [data, globalInputs, siteInputs, rateToCNY, country, policyState, platform]);

    const formatInputError = (error: ProfitInputError): string => {
        if (country === 'USD') {
            if (error.field === 'usHeadFreightConfigured') return t.tiktok.usHeadRequired;
            if (error.field === 'usLocalDeliveryMode') return t.tiktok.usLocalRequired;
            if (error.field === 'usDestinationRegion') return t.tiktok.usRegionRequired;
            if (error.field === 'usShippingDate') return t.tiktok.usShippingDateRequired;
            if (error.field.startsWith('usPackage')) {
                if (error.code === 'required') return t.tiktok.usPackageRequired;
                if (error.code === 'max' || error.code === 'invalid_enum') return t.tiktok.usLiveWeightError;
            }
        }
        switch (error.code) {
            case 'required': return t.errors.inputRequired;
            case 'min': return t.errors.inputMin.replace('{min}', String(error.min));
            case 'max': return error.field === 'platformCoupon'
                ? t.errors.platformCouponBudget
                : t.errors.inputMax.replace('{max}', String(error.max));
            case 'invalid_enum': return t.errors.inputEnum;
            default: return t.errors.inputFinite;
        }
    };
    const previewNodeErrors = Object.fromEntries(
        preview.errors
            .filter(error => Object.prototype.hasOwnProperty.call(DEFAULT_NODE_DATA, error.field))
            .map(error => [error.field, formatInputError(error)]),
    );
    const resolvedInputErrors = { ...previewNodeErrors, ...inputErrors };

    React.useEffect(() => {
        if (country === 'SGD' && !isTiktok && useTemplateShipping) {
            const productWeightResult = parseCanonicalProfitNumber(globalInputs.productWeight, { field: 'productWeight', min: 0 });
            const firstWeightResult = parseCanonicalProfitNumber(data.firstWeight, { field: 'firstWeight' });
            const lastMileResult = parseCanonicalProfitNumber(data.lastMileFee, { field: 'lastMileFee' });
            if (!productWeightResult.ok || !firstWeightResult.ok || !lastMileResult.ok) return;
            const productWeight = productWeightResult.value;
            const firstWeight = firstWeightResult.value;
            const currentLastMileFee = lastMileResult.value;

            if (firstWeight === 0) {
                const calculatedFee = calculateLastMileFee(productWeight);
                if (Math.abs(calculatedFee - currentLastMileFee) > 0.001) {
                    onUpdate(nodeId, { lastMileFee: calculatedFee });
                }
            } else {
                if (currentLastMileFee !== 0) {
                    onUpdate(nodeId, { lastMileFee: 0 });
                }
            }
        }
    }, [globalInputs.productWeight, data.firstWeight, data.lastMileFee, country, nodeId, onUpdate, isTiktok, useTemplateShipping]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        onUpdate(nodeId, { [e.target.name]: e.target.value });
    };

    const isMoneyField = (key: string) => [
        'platformCoupon', 'baseShippingFee',
        'extraShippingFee', 'crossBorderFee', 'warehouseOperationFee', 'lastMileFee',
        'buyerShippingFee', 'shippingSubsidy', 'tiktokOrderFee', 'affiliateProductTax',
        'growthServiceFeeCap', 'shippingServiceFeeCap', 'campaignServiceFeeCap',
        'manualShippingFee',
        'usHeadFreightFee', 'usHeadFreightRatePerKg', 'usDirectExtraFee',
    ].includes(key);
    const confirmedHeadFreight = (key: string): Partial<NodeData> => ['usHeadFreightFee', 'usHeadFreightRatePerKg'].includes(key) ? { usHeadFreightConfigured: 1 } : {};
    const clearMoneyDraft = (drafts: Record<string, string>, key: string) => {
        if (drafts[key] === undefined) return drafts;
        const next = { ...drafts };
        delete next[key];
        return next;
    };

    const renderInput = (key: string) => {
        const isMoney = isMoneyField(key);
        const isPlatformCoupon = key === 'platformCoupon';
        const inputLabel = country === 'USD' && Number(data.shippingCalculationMode) === 3 && key === 'lastMileFee'
            ? t.inputs.usLocalDeliveryFee : t.inputs[key] || key;
        const parsedValue = isMoney ? parseCanonicalProfitNumber(data[key], { field: key }) : null;
        const localValue = parsedValue?.ok
            ? isPlatformCoupon ? roundCurrencyAmount(parsedValue.value, currencyCode) : parsedValue.value
            : null;
        const convertedValue = localValue !== null && safeRate !== null ? localValue / safeRate : null;
        const cnyValue = convertedValue !== null && Number.isFinite(convertedValue) ? convertedValue : null;
        const formattedCNY = cnyValue === null
            ? null
            : isPlatformCoupon ? formatCurrencyAmount(cnyValue, 'CNY') : cnyValue.toFixed(2);
        if (isMoney && useLocalCurrency) {
            const displayValue = editingLocal[key] ?? (localValue === null
                ? String(data[key] ?? '')
                : isPlatformCoupon ? formatLocal(localValue) : localValue.toFixed(2));
            return (
                <div key={key} className="col-span-1 min-w-0">
                    <label className="block text-xs font-bold text-muted-foreground mb-0.5 truncate" title={`${inputLabel} (${country})`}>{inputLabel} ({country})</label>
                    <div className="relative">
                        <Input
                            key={`${key}-local`}
                            type="text"
                            inputMode="decimal"
                            name={key}
                            value={displayValue}
                            step="any"
                            aria-invalid={Boolean(resolvedInputErrors[key])}
                            aria-describedby={resolvedInputErrors[key] ? `${nodeId}-${key}-error` : undefined}
                            onChange={(e) => {
                                const draft = e.target.value;
                                let value: string | number = draft;
                                if (isPlatformCoupon) {
                                    const parsed = parseCanonicalProfitNumber(draft, { field: key });
                                    if (parsed.ok) value = parsed.value;
                                    setEditingPlatformCouponRate(null);
                                    setEditingCNY(prev => clearMoneyDraft(prev, key));
                                }
                                setEditingLocal(prev => ({ ...prev, [key]: draft }));
                                onUpdate(nodeId, { [key]: value, ...confirmedHeadFreight(key) });
                            }}
                            onBlur={(e) => {
                                // Moving to a section toggle should preserve the editing draft.
                                if (platform === 'tiktok' && e.relatedTarget instanceof HTMLElement
                                    && e.relatedTarget.hasAttribute('data-tiktok-settings-toggle')) return;
                                setEditingLocal(prev => clearMoneyDraft(prev, key));
                                // Coupon edits already write the site-currency value on change.
                                if (isPlatformCoupon) return;
                                const parsed = parseCanonicalProfitNumber(e.target.value, { field: key });
                                onUpdate(nodeId, { [key]: parsed.ok ? parsed.value : e.target.value, ...confirmedHeadFreight(key) });
                            }}
                            onFocus={(e) => e.target.select()}
                            className={`w-full h-9 px-2 rounded-lg border outline-none text-sm font-bold transition-all ${resolvedInputErrors[key]
                                ? 'border-rose-400 bg-destructive/10 text-danger focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                                : 'border-border bg-card text-foreground focus:border-primary focus:ring-2 focus:ring-slate-100'}`}
                        />
                    </div>
                    {resolvedInputErrors[key] && <div id={`${nodeId}-${key}-error`} className="text-[10px] text-danger font-bold mt-0.5 px-1">{resolvedInputErrors[key]}</div>}
                    {formattedCNY !== null && localValue !== 0 && (
                        <div className="profit-node-money-equivalent text-[10px] text-primary font-bold text-right mt-0.5 px-1">
                            ≈ {formattedCNY} CNY
                        </div>
                    )}
                </div>
            );
        }
        if (isMoney) {
            const couponNeedsRate = isPlatformCoupon && safeRate === null;
            const displayValue = couponNeedsRate ? '' : editingCNY[key] ?? formattedCNY ?? String(data[key] ?? '');
            return (
                <div key={key} className="col-span-1 min-w-0">
                    <label className="block text-xs font-bold text-muted-foreground mb-0.5 truncate" title={`${inputLabel} (CNY)`}>{inputLabel} (CNY)</label>
                    <div className="relative">
                        <Input
                            type="text"
                            inputMode="decimal"
                            name={key}
                            value={displayValue}
                            step="any"
                            disabled={couponNeedsRate}
                            aria-invalid={Boolean(resolvedInputErrors[key])}
                            aria-describedby={resolvedInputErrors[key] ? `${nodeId}-${key}-error` : undefined}
                            onChange={(e) => {
                                if (couponNeedsRate) return;
                                if (isPlatformCoupon) {
                                    setEditingPlatformCouponRate(null);
                                    setEditingLocal(prev => clearMoneyDraft(prev, key));
                                }
                                setEditingCNY(prev => ({ ...prev, [key]: e.target.value }));
                                const parsed = parseCanonicalProfitNumber(e.target.value, { field: key });
                                onUpdate(nodeId, {
                                    [key]: parsed.ok && safeRate !== null ? parsed.value * safeRate : e.target.value,
                                    ...confirmedHeadFreight(key),
                                });
                            }}
                            onBlur={(e) => {
                                if (platform === 'tiktok' && e.relatedTarget instanceof HTMLElement
                                    && e.relatedTarget.hasAttribute('data-tiktok-settings-toggle')) return;
                                setEditingCNY(prev => clearMoneyDraft(prev, key));
                                if (isPlatformCoupon) return;
                                const parsed = parseCanonicalProfitNumber(e.target.value, { field: key });
                                onUpdate(nodeId, {
                                    [key]: parsed.ok && safeRate !== null ? parsed.value * safeRate : e.target.value,
                                    ...confirmedHeadFreight(key),
                                });
                            }}
                            onFocus={(e) => e.target.select()}
                            className={`w-full h-9 px-2 rounded-lg border outline-none text-sm font-bold transition-all ${resolvedInputErrors[key]
                                ? 'border-rose-400 bg-destructive/10 text-danger focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                                : 'border-border bg-card text-foreground focus:border-primary focus:ring-2 focus:ring-slate-100'}`}
                        />
                    </div>
                    {resolvedInputErrors[key] && <div id={`${nodeId}-${key}-error`} className="text-[10px] text-danger font-bold mt-0.5 px-1">{resolvedInputErrors[key]}</div>}
                    {localValue !== null && localValue !== 0 && (
                        <div className="profit-node-money-equivalent text-[10px] text-success font-bold text-right mt-0.5 flex items-center justify-end gap-1 px-1">
                            <span>≈ {formatLocal(localValue)} {country}</span>
                        </div>
                    )}
                </div>
            );
        }
        return (
            <NumberInput
                key={key}
                label={inputLabel}
                name={key}
                value={data[key] ?? ''}
                onChange={handleChange}
                error={resolvedInputErrors[key]}
            />
        );
    };
    const firstWeightResult = parseCanonicalProfitNumber(data.firstWeight, { field: 'firstWeight' });
    const usesAutomaticLastMileFee = firstWeightResult.ok && firstWeightResult.value === 0;
    const couponAmountResult = parseCanonicalProfitNumber(data.platformCoupon, {
        field: 'platformCoupon',
        min: 0,
    });
    const couponRevenueResult = parseCanonicalProfitNumber(siteInputs.totalRevenue, {
        field: 'totalRevenue',
        min: 0,
    });
    const canEditPlatformCouponRate = (
        couponRevenueResult.ok
        && couponRevenueResult.value > 0
        && safeRate !== null
    );
    const derivedPlatformCouponRate = (
        couponAmountResult.ok
        && couponRevenueResult.ok
        && safeRate !== null
    )
        ? derivePlatformCouponRate(
            couponAmountResult.value,
            couponRevenueResult.value,
            safeRate,
        )
        : null;
    const displayedPlatformCouponRate = editingPlatformCouponRate
        ?? (derivedPlatformCouponRate === null ? '' : derivedPlatformCouponRate.toFixed(2));
    const parsedEditingCouponRate = useMemo(() => editingPlatformCouponRate === null
        ? null
        : parseCanonicalProfitNumber(editingPlatformCouponRate, {
            field: 'platformCouponRate',
            min: 0,
            max: 100,
        }), [editingPlatformCouponRate]);
    const invalidCouponRateDraft = parsedEditingCouponRate?.ok === false;
    const results = invalidCouponRateDraft ? null : preview.result;
    const platformCouponRateInvalid = (
        invalidCouponRateDraft
        || Boolean(resolvedInputErrors.platformCouponRate)
        || Boolean(resolvedInputErrors.platformCoupon)
    );
    const platformCouponRateErrorMessage = parsedEditingCouponRate?.ok === false
        ? formatInputError(parsedEditingCouponRate.error)
        : resolvedInputErrors.platformCouponRate
            || resolvedInputErrors.platformCoupon
            || t.errors.inputFinite;

    React.useEffect(() => {
        if (!onInputValidationChange) return;
        onInputValidationChange(
            nodeId,
            parsedEditingCouponRate?.ok === false ? parsedEditingCouponRate.error : null,
        );
        return () => onInputValidationChange(nodeId, null);
    }, [nodeId, onInputValidationChange, parsedEditingCouponRate]);

    const renderPlatformCouponRateInput = () => (
        <div key="platformCouponRate" className="col-span-1 min-w-0">
            <label className="block text-xs font-bold text-muted-foreground mb-0.5 truncate" title={t.inputs.platformCouponRate}>
                {t.inputs.platformCouponRate}
            </label>
            <div className="relative">
                <Input
                    type="text"
                    inputMode="decimal"
                    name="platformCouponRate"
                    value={displayedPlatformCouponRate}
                    disabled={!canEditPlatformCouponRate}
                    aria-invalid={platformCouponRateInvalid}
                    aria-describedby={platformCouponRateInvalid ? `${nodeId}-platformCouponRate-error` : undefined}
                    onChange={(event) => {
                        const nextValue = event.target.value;
                        setEditingPlatformCouponRate(nextValue);
                        const parsed = parseCanonicalProfitNumber(nextValue, {
                            field: 'platformCouponRate',
                            min: 0,
                            max: 100,
                        });
                        if (!parsed.ok || !couponRevenueResult.ok || safeRate === null) return;
                        const amount = derivePlatformCouponAmountLocal(
                            parsed.value,
                            couponRevenueResult.value,
                            safeRate,
                        );
                        if (amount !== null) {
                            setEditingLocal(prev => clearMoneyDraft(prev, 'platformCoupon'));
                            setEditingCNY(prev => clearMoneyDraft(prev, 'platformCoupon'));
                            onUpdate(nodeId, { platformCoupon: amount });
                        }
                    }}
                    onBlur={event => {
                        if (platform === 'tiktok' && event.relatedTarget instanceof HTMLElement
                            && event.relatedTarget.hasAttribute('data-tiktok-settings-toggle')) return;
                        if (parsedEditingCouponRate?.ok === true) {
                            setEditingPlatformCouponRate(null);
                        }
                    }}
                    onFocus={(event) => event.target.select()}
                    className={`w-full h-9 px-2 pr-7 rounded-lg border outline-none text-sm font-bold transition-all disabled:bg-muted disabled:text-muted-foreground ${platformCouponRateInvalid
                        ? 'border-rose-400 bg-destructive/10 text-danger focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                        : 'border-border bg-card text-foreground focus:border-primary focus:ring-2 focus:ring-slate-100'}`}
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-bold pointer-events-none">%</span>
            </div>
            {platformCouponRateInvalid && (
                <div id={`${nodeId}-platformCouponRate-error`} className="text-[10px] text-danger font-bold mt-0.5 px-1">
                    {platformCouponRateErrorMessage}
                </div>
            )}
        </div>
    );

    const shippingMode = Number(data.shippingCalculationMode ?? 0);
    const renderBaseInputs = () => config.fields.base.map(key => key === 'platformCouponRate' ? renderPlatformCouponRateInput() : renderInput(key));
    const serviceKeys = ['tiktokOrderFee', 'affiliateProductTax', 'growthServiceFeeRate', 'growthServiceFeeCap', 'shippingServiceFeeRate', 'shippingServiceFeeCap', 'campaignServiceFeeRate', 'campaignServiceFeeCap', 'mdvServiceFeeRate', 'fssServiceFeeRate', 'ccbServiceFeeRate', 'vatRate', 'corporateIncomeTaxRate'];
    const hasFieldError = (keys: string[]) => keys.some(key => Boolean(resolvedInputErrors[key]));
    const moneySummary = (value: unknown, fromCNY = false) => {
        const parsed = parseCanonicalProfitNumber(value, { field: 'summary', ...(fromCNY ? {} : { min: 0 }) });
        if (!parsed.ok || safeRate === null) return '—';
        const amount = fromCNY ? parsed.value : parsed.value / safeRate;
        if (!Number.isFinite(amount) || !Number.isFinite(amount * safeRate)) return '—';
        return useLocalCurrency ? `${formatLocal(amount * safeRate)} ${country}` : `¥${amount.toFixed(2)}`;
    };
    const percentSummary = (value: unknown) => {
        const parsed = parseCanonicalProfitNumber(value, { field: 'summary', min: 0, max: 100 });
        return parsed.ok ? `${parsed.value}%` : '—';
    };
    const positive = (key: string) => {
        const parsed = parseCanonicalProfitNumber(data[key], { field: key });
        return parsed.ok && parsed.value > 0;
    };
    const rateAndCapSummary = (label: string, key: string, cap: string) =>
        `${label} ${percentSummary(data[key])}${positive(cap) ? ` ≤${moneySummary(data[cap])}` : ''}`;
    const logisticsSummary = [
        `${t.tiktok.summaryShipping} ${moneySummary(results?.shippingFee, true)}`,
        ...(shippingMode === 3 && country === 'USD' ? [
            `${t.tiktok.usHeadFreight} ${shippingPreview.quote ? moneySummary(shippingPreview.quote.headFreightFeeLocal) : '—'}`,
            `${t.tiktok.usLocalDelivery} ${shippingPreview.quote ? moneySummary(shippingPreview.quote.localDeliveryFeeLocal) : '—'}`,
        ] : shippingMode === 4 && country === 'USD' ? [
            [t.tiktok.usDirectGeneral, t.tiktok.usDirectSpecial, t.tiktok.usDirectSensitive][Number(data.usDirectCargoType)] ?? '—',
            ...(positive('usDirectExtraFee') ? [`${t.inputs.usDirectExtraFee} ${moneySummary(data.usDirectExtraFee)}`] : []),
        ] : shippingMode !== 2 ? [`${t.tiktok.summaryLastMile} ${moneySummary(data.lastMileFee)}`] : []),
        ...(isTiktok && positive('buyerShippingFee') ? [`${t.tiktok.summaryBuyerShipping} ${moneySummary(data.buyerShippingFee)}`] : []),
        ...(isTiktok && positive('shippingSubsidy') ? [`${t.tiktok.summarySubsidy} ${moneySummary(data.shippingSubsidy)}`] : []),
    ].join(' · ');
    const servicesSummary = [
        ...(isTiktok && (country === 'MYR' || country === 'SGD') ? [positive('campaignServiceFeeRate') ? rateAndCapSummary('BXP', 'campaignServiceFeeRate', 'campaignServiceFeeCap') : t.tiktok.summaryNoBxp] : []),
        ...(isTiktok && (country === 'THB' || country === 'PHP' || positive('growthServiceFeeRate')) ? [rateAndCapSummary(t.tiktok.summaryGrowth, 'growthServiceFeeRate', 'growthServiceFeeCap')] : []),
        ...(isTiktok && positive('shippingServiceFeeRate') ? [rateAndCapSummary(t.tiktok.shippingServiceFee, 'shippingServiceFeeRate', 'shippingServiceFeeCap')] : []),
        ...(isTiktok ? [`${t.tiktok.summaryOrder} ${moneySummary(data.tiktokOrderFee)}`] : []),
        ...(isTiktok && !(country === 'MYR' || country === 'SGD') && positive('campaignServiceFeeRate') ? [rateAndCapSummary(t.tiktok.summaryCampaign, 'campaignServiceFeeRate', 'campaignServiceFeeCap')] : []),
        ...(isTiktok && positive('affiliateProductTax') ? [`${t.inputs.affiliateProductTax} ${moneySummary(data.affiliateProductTax)}`] : []),
        ...(['growth', 'shipping', 'campaign'].flatMap(fee => isTiktok && positive(`${fee}ServiceFeeCap`) && !positive(`${fee}ServiceFeeRate`)
            ? [`${t.inputs[`${fee}ServiceFeeCap`]} ${moneySummary(data[`${fee}ServiceFeeCap`])}`] : [])),
    ].join(' · ');
    // Keep invalid inactive fields reachable without rendering a second copy of a visible input.
    const logisticsInputs = [
        'lastMileFee', 'buyerShippingFee', 'shippingSubsidy', 'manualShippingFee',
        ...(!useTemplateShipping ? config.fields.shipping : []),
    ].filter(key => {
        if (key === 'manualShippingFee') return shippingMode !== 2 && Boolean(resolvedInputErrors[key]);
        if (resolvedInputErrors[key]) return true;
        if (key === 'buyerShippingFee' || key === 'shippingSubsidy') return isTiktok;
        if (key === 'lastMileFee') return shippingMode === 3 && country === 'USD' && Number(data.usLocalDeliveryMode) === 1
            || shippingMode === 1 || useTemplateShipping && (isTiktok || country === 'SGD' && usesAutomaticLastMileFee);
        return false;
    });
    const serviceInputs = serviceKeys.filter(key => Boolean(resolvedInputErrors[key])
        || isTiktok && !['mdvServiceFeeRate', 'fssServiceFeeRate', 'ccbServiceFeeRate', 'vatRate', 'corporateIncomeTaxRate'].includes(key));

    const renderUSSelect = (key: string, label: string, options: Array<[number, string]>) => {
        const value = String(data[key] ?? 0);
        const error = resolvedInputErrors[key];
        const id = `${nodeId}-${key}`;
        return <div className="col-span-2" key={key}>
            <label htmlFor={id} className="block text-xs font-bold text-muted-foreground mb-0.5">{label}</label>
            <NodeNumberSelect id={id} name={key} label={label} value={value} options={options} error={error}
                onValueChange={next => onUpdate(nodeId, { [key]: next })} />
            {error && <div id={`${id}-error`} className="text-[10px] text-danger font-bold mt-0.5">{error}</div>}
        </div>;
    };
    const renderUSLogisticsSettings = () => {
        const active = country === 'USD' && shippingMode === 3;
        if (!active && !hasFieldError(US_LOGISTICS_KEYS)) return null;
        const live = active && [2, 3].includes(Number(data.usLocalDeliveryMode));
        const showHead = active || hasFieldError(['usHeadFreightFee', 'usHeadFreightRatePerKg', 'usHeadFreightConfigured']);
        const rawDate = String(data.usShippingDate ?? '');
        const dateValue = /^\d{8}$/.test(rawDate) ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : '';
        return <div className="space-y-2 mb-3">
            {showHead && <>
                <p className="text-xs text-muted-foreground">{t.tiktok.usHeadFreightHint}</p>
                <div className="profit-node-fields">{renderInput('usHeadFreightFee')}{renderInput('usHeadFreightRatePerKg')}</div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox name="usHeadFreightConfigured" checked={Number(data.usHeadFreightConfigured) === 1}
                        aria-invalid={Boolean(resolvedInputErrors.usHeadFreightConfigured)} aria-describedby={resolvedInputErrors.usHeadFreightConfigured ? `${nodeId}-usHeadFreightConfigured-error` : undefined}
                        onCheckedChange={checked => onUpdate(nodeId, { usHeadFreightConfigured: checked === true ? 1 : 0 })} className="h-4 w-4 accent-blue-600" />
                    {t.tiktok.usHeadConfirmed}
                </label>
                {resolvedInputErrors.usHeadFreightConfigured && <p id={`${nodeId}-usHeadFreightConfigured-error`} className="text-[10px] text-danger font-bold">{resolvedInputErrors.usHeadFreightConfigured}</p>}
            </>}
            {(active || resolvedInputErrors.usLocalDeliveryMode) && renderUSSelect('usLocalDeliveryMode', t.tiktok.usLocalMode, [
                [0, t.tiktok.usLocalUnconfigured], [1, t.tiktok.usLocalManual], [2, t.tiktok.usLocalStandardLive], [3, t.tiktok.usLocalCbtLive], [4, t.tiktok.usLocalIncluded],
            ])}
            {(live || resolvedInputErrors.usDestinationRegion) && renderUSSelect('usDestinationRegion', t.tiktok.usRegion, [
                [0, t.tiktok.usRegionUnconfirmed], [1, t.tiktok.usRegionContiguous], [2, t.tiktok.usRegionOther],
            ])}
            <div className="profit-node-fields">
                {['usPackageLengthCm', 'usPackageWidthCm', 'usPackageHeightCm'].filter(key => live || resolvedInputErrors[key]).map(renderInput)}
                {(live || resolvedInputErrors.usShippingDate) && <div className="col-span-full">
                    <label htmlFor={`${nodeId}-usShippingDate`} className="block text-xs font-bold text-muted-foreground mb-0.5">{t.tiktok.usShippingDate}</label>
                    <Input id={`${nodeId}-usShippingDate`} name="usShippingDate" type="date" min={live ? '2026-09-21' : undefined} max={live ? '2027-01-17' : undefined} value={dateValue}
                        aria-invalid={Boolean(resolvedInputErrors.usShippingDate)} aria-describedby={resolvedInputErrors.usShippingDate ? `${nodeId}-usShippingDate-error` : undefined}
                        onChange={event => onUpdate(nodeId, { [event.target.name]: event.target.value ? Number(event.target.value.replaceAll('-', '')) : '' })}
                        className={`w-full h-9 px-2 rounded-lg border text-sm ${resolvedInputErrors.usShippingDate ? 'border-rose-400 bg-destructive/10 text-danger' : 'border-border bg-card text-foreground'}`} />
                    {resolvedInputErrors.usShippingDate && <p id={`${nodeId}-usShippingDate-error`} className="text-[10px] text-danger font-bold mt-0.5">{resolvedInputErrors.usShippingDate}</p>}
                </div>}
            </div>
            {live && <p className="text-xs text-muted-foreground">{t.tiktok.usLiveEligibility}</p>}
        </div>;
    };

    const renderUSDirectSettings = () => {
        const active = country === 'USD' && shippingMode === 4;
        if (!active && !hasFieldError(['usDirectCargoType', 'usDirectExtraFee'])) return null;
        return <div className="space-y-2 mb-3">
            {(active || resolvedInputErrors.usDirectCargoType) && renderUSSelect('usDirectCargoType', t.tiktok.usDirectCargo, [
                [0, t.tiktok.usDirectGeneral], [1, t.tiktok.usDirectSpecial], [2, t.tiktok.usDirectSensitive],
            ])}
            {(active || resolvedInputErrors.usDirectExtraFee) && renderInput('usDirectExtraFee')}
            {active && <p className="text-xs text-muted-foreground">{t.tiktok.usDirectBuyerHint}</p>}
        </div>;
    };

    const renderTiktokPresetControls = () => isTiktok ? <>
        {isUSCrossBorder && <div className="space-y-1 text-xs text-muted-foreground">
            <label htmlFor={nodeId + '-campaignPreset'}>{t.tiktok.usCampaignProgram}</label>
            <NodeNumberSelect id={nodeId + '-campaignPreset'} name="campaignPreset" label={t.tiktok.usCampaignProgram}
                value={[0, 1].includes(Number(data.campaignServiceFeeRate)) ? String(data.campaignServiceFeeRate) : 'manual'}
                options={[[0, t.tiktok.usNoCampaign], [1, t.tiktok.usStandardCampaign], ['manual', t.tiktok.manual, true]]}
                onValueChange={value => onUpdate(nodeId, { campaignServiceFeeRate: value, campaignServiceFeeCap: 0 })} />
        </div>}
        {(country === 'THB' || country === 'PHP') && <div className="space-y-1 text-xs text-muted-foreground">
            <label htmlFor={nodeId + '-growthPreset'}>{t.tiktok.growthGroup}</label>
            <NodeNumberSelect id={nodeId + '-growthPreset'} name="growthPreset" label={t.tiktok.growthGroup}
                value={(country === 'THB' ? [8.03, 6.96] : [1.5, 1]).includes(Number(data.growthServiceFeeRate)) ? String(data.growthServiceFeeRate) : 'manual'}
                options={[...(country === 'THB' ? [[8.03, t.tiktok.otherGoods], [6.96, t.tiktok.electronics]] : [[1.5, t.tiktok.higherGroup], [1, t.tiktok.lowerGroup]]) as Array<[number, string]>, ['manual', t.tiktok.manual, true]]}
                onValueChange={value => onUpdate(nodeId, { growthServiceFeeRate: value })} />
        </div>}
        {(country === 'MYR' || country === 'SGD') && <div className="space-y-1 text-xs text-muted-foreground">
            <label htmlFor={nodeId + '-bxpPreset'}>{t.tiktok.bxp}</label>
            <NodeNumberSelect id={nodeId + '-bxpPreset'} name="bxpPreset" label={t.tiktok.bxp}
                value={(country === 'MYR' ? [0, 4.86] : [0, 3.27, 5.45, 4.36, 6.54]).includes(Number(data.campaignServiceFeeRate)) ? String(data.campaignServiceFeeRate) : 'manual'}
                options={[[0, t.tiktok.noBxp], ...(country === 'MYR' ? [[4.86, t.tiktok.myBxp]] : [[3.27, t.tiktok.dailyLow], [5.45, t.tiktok.dailyHigh], [4.36, t.tiktok.campaignLow], [6.54, t.tiktok.campaignHigh]]) as Array<[number, string]>, ['manual', t.tiktok.manual, true]]}
                onValueChange={value => onUpdate(nodeId, { campaignServiceFeeRate: value, campaignServiceFeeCap: country === 'SGD' ? 30 : 0 })} />
        </div>}
    </> : null;

    const renderTiktokSettings = () => <div className="space-y-2 p-2.5 lg:py-1">
        {!policyState.invalid && !isTiktok && <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted-foreground">
            <span>{t.tiktok.compactLegacy}</span>
            <Button variant="ghost" size="sm" type="button" onClick={() => onUpgrade?.(nodeId)} disabled={!onUpgrade}
                className="font-bold text-primary disabled:opacity-40">{t.tiktok.upgrade}</Button>
        </div>}
        {isUpgradePreview && <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-warning">
            <span>{t.tiktok.compactUpgradePreview}</span>
            <Button variant="ghost" size="sm" type="button" className="font-bold underline" onClick={() => onCancelUpgrade?.(nodeId)}>{t.tiktok.cancelUpgrade}</Button>
        </div>}
        <div className="profit-node-fields">
            {renderBaseInputs()}
            {(isTiktok || resolvedInputErrors.affiliateCommissionRate) && renderInput('affiliateCommissionRate')}
            {config.fields.services.includes('warehouseOperationFee') && renderInput('warehouseOperationFee')}
            {useTemplateShipping && config.fields.shipping.map(renderInput)}
        </div>
        {isTiktok && <p className="text-[10px] text-muted-foreground">{isUSCrossBorder ? t.tiktok.usCrossBorderCategoryHint : t.tiktok.compactCategoryHint}</p>}
        <TiktokShippingControls data={data} strings={t} currency={country} useLocalCurrency={useLocalCurrency}
            usSegmentedSupported={isTiktok}
            supported={shippingPreview.supported} quote={shippingPreview.quote} quoteError={shippingPreview.error}
            actualShippingFeeLocal={results && safeRate !== null ? (results.actualShippingFee ?? results.shippingFee) * safeRate : null}
            onUpdate={partial => onUpdate(nodeId, partial)} renderInput={renderInput} />
        <TiktokSettingsGroup title={t.tiktok.groupLogistics} summary={logisticsSummary}
            hasError={hasFieldError([...logisticsInputs, 'shippingCalculationMode', ...US_LOGISTICS_KEYS])
                || country === 'USD' && [3, 4].includes(shippingMode) && Boolean(shippingPreview.error)}>
            {resolvedInputErrors.shippingCalculationMode && <p role="alert" className="mb-2 text-xs text-danger">{resolvedInputErrors.shippingCalculationMode}</p>}
            {renderUSLogisticsSettings()}
            {renderUSDirectSettings()}
            <div className="profit-node-fields">{logisticsInputs.map(renderInput)}</div>
        </TiktokSettingsGroup>
        <TiktokSettingsGroup title={t.tiktok.groupServices} summary={servicesSummary} hasError={hasFieldError(serviceKeys)}>
            <div className="space-y-3">
                {renderTiktokPresetControls()}
                <div className="profit-node-fields">{serviceInputs.map(renderInput)}</div>
            </div>
        </TiktokSettingsGroup>
    </div>;

    return (
        <div data-profit-node={nodeId} className={`profit-node-card min-w-0 w-full border-2 ${config.colors.border} rounded-xl bg-card shadow-sm flex flex-col overflow-hidden transition-shadow hover:shadow-md`}>
            {/* Header */}
            <div data-profit-section="header" className={`${config.colors.bg} dark:bg-muted/50 px-2.5 py-1 flex items-center justify-between gap-2 border-b ${config.colors.border}`}>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold text-primary-foreground bg-primary`}>
                            {t.matrix.platforms[platform] || config.name}
                        </span>
                        <span className="min-w-0 break-words text-sm font-black text-foreground tracking-tight">{siteName}</span>
                    {nodeName && (
                        <div className="max-w-full break-words text-[11px] text-muted-foreground font-bold bg-muted/50 px-1.5 py-0.5 rounded border border-border/50">
                            {nodeName}
                        </div>
                    )}
                    {isPricingBasis && <span className="rounded bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                        {t.targetPricing.basisBadge}
                    </span>}
                </div>
                <Button variant="ghost" size="sm" aria-label={t.templates.delete} onClick={() => onDelete(nodeId)} className="h-7 shrink-0 p-1.5 text-muted-foreground hover:text-red-500 transition-colors">
                    <Trash2 size={16} />
                </Button>
            </div>

            {results && (
                <div data-profit-section="result" className="border-b border-border bg-gradient-to-b from-muted to-card">
                    <ProfitBreakdown
                        result={results}
                        currency={currencyCode}
                        rateToCNY={rateToCNY}
                        useLocalCurrency={useLocalCurrency}
                        platformName={t.matrix.platforms[platform] || config.name}
                        siteName={siteName}
                        nodeName={nodeName}
                        strings={t}
                    />
                </div>
            )}

            {/* Configurable Inputs Block */}
            <div data-profit-section="controls" className="min-w-0">
                {platform === 'tiktok' ? renderTiktokSettings() : <div className="p-2.5 lg:py-1">
                    <div className="profit-node-fields">
                        {renderBaseInputs()}
                        {useTemplateShipping && config.fields.shipping.map(renderInput)}

                        {config.fields.services.includes('mdvServiceFeeRate') && !SERVICE_FEE_EXEMPT_CURRENCIES.includes(country as CurrencyCode) && renderInput('mdvServiceFeeRate')}
                        {config.fields.services.includes('fssServiceFeeRate') && !SERVICE_FEE_EXEMPT_CURRENCIES.includes(country as CurrencyCode) && renderInput('fssServiceFeeRate')}
                        {config.fields.services.includes('ccbServiceFeeRate') && !SERVICE_FEE_EXEMPT_CURRENCIES.includes(country as CurrencyCode) && renderInput('ccbServiceFeeRate')}
                        {config.fields.services.includes('warehouseOperationFee') && renderInput('warehouseOperationFee')}
                        {useTemplateShipping && (isTiktok || country === 'SGD' && usesAutomaticLastMileFee) && renderInput('lastMileFee')}
                    </div>
                </div>}
            </div>

            {(preview.errors.length > 0 || invalidCouponRateDraft) && (
                <div role="alert" className="border-t border-rose-100 bg-destructive/10 px-4 py-2 text-[11px] font-bold text-danger">
                    {t.errors.inputValidationFailed}
                </div>
            )}

            <ProfitNodeTemplateActions nodeId={nodeId} strings={t.matrix} saving={isSavingTemplate} canSave={Boolean(results)}
                onSaveTemplate={onSaveTemplate} update={updateTemplate} />
        </div>
    );
};
