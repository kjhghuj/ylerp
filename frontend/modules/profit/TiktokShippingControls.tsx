import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import React from 'react';
import type { NodeData } from './types';
import type { translations } from '../../translations';

type ProfitStrings = typeof translations['zh']['profit'];

export interface ShippingQuotePreview {
    amountCNY: number;
    amountLocal: number;
    billableWeightGrams: number | null;
    headFreightFeeLocal?: number;
    headFreightFeeCNY?: number;
    localDeliveryFeeLocal?: number;
    localDeliveryFeeCNY?: number;
    isOfficialLocalQuote?: boolean;
}

interface TiktokShippingControlsProps {
    data: NodeData;
    strings: ProfitStrings;
    currency: string;
    useLocalCurrency: boolean;
    supported: boolean;
    usSegmentedSupported?: boolean;
    quote: ShippingQuotePreview | null;
    quoteError?: string;
    actualShippingFeeLocal: number | null;
    onUpdate: (partial: Partial<NodeData>) => void;
    renderInput: (key: string) => React.ReactNode;
}

export const TiktokShippingControls: React.FC<TiktokShippingControlsProps> = ({
    data, strings, currency, useLocalCurrency, supported, quote, quoteError,
    actualShippingFeeLocal, usSegmentedSupported = true, onUpdate, renderInput,
}) => {
    const t = strings.tiktok;
    const mode = Number(data.shippingCalculationMode ?? 0);
    const switchToManual = () => onUpdate({
        shippingCalculationMode: 2,
        // Retain a previously entered total; otherwise start from the current quote.
        manualShippingFee: Number(data.manualShippingFee) > 0 ? data.manualShippingFee : actualShippingFeeLocal ?? 0,
    });
    const isUS = currency === 'USD';
    const isTemplateMode = mode === 0 || !(isUS ? [0, 1, 2, 3, 4] : [0, 1, 2]).includes(mode);
    const formatAmount = (local: number, cny: number) => useLocalCurrency ? `${local.toFixed(2)} ${currency}` : `¥${cny.toFixed(2)}`;
    return <div className="rounded-lg border border-border bg-muted/40 p-2 space-y-1.5">
        {isUS ? <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-xs font-bold text-foreground">{mode === 4 ? t.usDirectShipping : mode === 3 ? t.usSegmentedShipping : t.usManualShipping}</span>
            {mode === 3 ? <Button variant="ghost" size="sm" type="button" onClick={switchToManual} className="text-xs font-bold text-primary underline">{t.switchManualShipping}</Button>
                : usSegmentedSupported && <Button variant="ghost" size="sm" type="button" onClick={() => onUpdate({ shippingCalculationMode: 3 })} className="text-xs font-bold text-primary underline">{t.usUseSegmentedShipping}</Button>}
        </div> : <label className="flex items-center gap-2 text-xs font-bold text-foreground">
            <Switch checked={mode === 1} disabled={!supported}
                aria-label={t.automaticShipping}
                onCheckedChange={checked => checked ? onUpdate({ shippingCalculationMode: 1 }) : switchToManual()}
                 />
            {t.automaticShipping}
        </label>}
        {isUS && <label className="flex items-center gap-2 text-xs font-bold text-foreground">
            <Switch checked={mode === 4} disabled={!usSegmentedSupported}
                aria-label={t.usAutomaticDirectShipping}
                onCheckedChange={checked => checked ? onUpdate({ shippingCalculationMode: 4 }) : switchToManual()}
                 />
            {t.usAutomaticDirectShipping}
        </label>}
        {isUS && mode !== 3 && mode !== 4 && <p className="text-xs text-muted-foreground">{t.usShippingHint}</p>}
        {!supported && !isUS && <p className="text-xs text-warning">{t.compactUnsupportedShipping}</p>}
        {!supported && mode === 1 && <Button variant="ghost" size="sm" type="button" onClick={switchToManual} className="text-xs font-bold text-primary underline">{t.switchManualShipping}</Button>}
        {isTemplateMode && <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-xs text-muted-foreground">{t.compactTemplateShippingHint}</p>
            <Button variant="ghost" size="sm" type="button" onClick={switchToManual} className="text-xs font-bold text-primary underline">{t.switchManualShipping}</Button>
        </div>}
        {mode === 2 && <div className="grid grid-cols-2 gap-x-3 gap-y-2">{renderInput('manualShippingFee')}</div>}
        {isUS && mode === 4 && <>
            {quote ? <>
                <p className="text-sm font-bold text-primary">{t.usTotalShippingQuote}: {formatAmount(quote.amountLocal, quote.amountCNY)}</p>
                <p className="text-xs text-muted-foreground">{t.shippingWeight}: {quote.billableWeightGrams} g</p>
                <p className="text-xs text-muted-foreground">{t.usDirectIncluded}</p>
            </> : <p className="text-xs text-warning" role={quoteError ? 'alert' : undefined}>{quoteError || t.shippingWeightRequired}</p>}
        </>}
        {isUS && mode === 3 && <>
            {quote ? <>
                <p className="text-sm font-bold text-primary">{t.usTotalShippingQuote}: {formatAmount(quote.amountLocal, quote.amountCNY)}</p>
                {quote.headFreightFeeLocal !== undefined && quote.headFreightFeeCNY !== undefined
                    && quote.localDeliveryFeeLocal !== undefined && quote.localDeliveryFeeCNY !== undefined &&
                    <p className="text-xs text-muted-foreground">{t.usHeadFreight}: {formatAmount(quote.headFreightFeeLocal, quote.headFreightFeeCNY)} · {t.usLocalDelivery}: {formatAmount(quote.localDeliveryFeeLocal, quote.localDeliveryFeeCNY)}</p>}
                {quote.billableWeightGrams !== null && <p className="text-xs text-muted-foreground">{t.shippingWeight}: {Math.round(quote.billableWeightGrams)} g</p>}
                <p className="text-xs text-muted-foreground">{quote.isOfficialLocalQuote ? t.usQuoteOfficialLocal : t.usQuoteManualLocal}</p>
            </> : <p className="text-xs text-warning" role={quoteError ? 'alert' : undefined}>{quoteError || t.usQuoteRequired}</p>}
        </>}
        {mode === 1 && supported && <>
            {quote ? <>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <p className="text-sm font-bold text-primary">
                        {t.shippingQuote}: {formatAmount(quote.amountLocal, quote.amountCNY)}
                    </p>
                    <p className="text-xs text-muted-foreground">{t.shippingWeight}: {quote.billableWeightGrams} g</p>
                </div>
                <p className="text-xs text-muted-foreground">{t.compactShippingHint}</p>
            </> : <p className="text-xs text-warning" role={quoteError ? 'alert' : undefined}>{quoteError || t.shippingWeightRequired}</p>}
        </>}
    </div>;
};
