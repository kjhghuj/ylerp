import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PlatformCard } from '../modules/PlatformCard';
import { zh } from '../locales/zh';
import { DEFAULT_NODE_DATA, DEFAULT_SITE_INPUTS } from '../modules/profit/types';

const profitMocks = vi.hoisted(() => ({
  calculateProfit: vi.fn(),
  calculateLastMileFee: vi.fn(() => 2.03),
}));

vi.mock('../modules/profit/calculateProfit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../modules/profit/calculateProfit')>();
  return { ...actual, ...profitMocks };
});

const result = {
  purchaseCost: 10,
  totalRevenue: 100,
  commission: 1,
  transactionFee: 2,
  serviceFee: 3,
  shippingFee: 4,
  platformFee: 5,
  totalTax: 6,
  adFee: 7,
  damage: 8,
  finalRevenueCNY: 50,
  finalRevenueLocal: 100,
  roi: 500,
  margin: 50,
  vat: 1,
  corporateIncomeTax: 5,
  costTaxAmount: 9.99,
  grossSellerCoupon: 11.11,
  sellerCouponSellerContribution: 22.22,
  sellerCouponPlatformContribution: 33.33,
  actualSellerCoupon: 22.22,
  platformCouponCNY: 44.44,
  taxableRevenue: 60,
  buyerPaidRevenue: 55.56,
  revenueAfterSellerCoupon: 70,
};

const defaultProps = {
  nodeId: 'node-1',
  platform: 'shopee' as const,
  country: 'MYR',
  data: { ...DEFAULT_NODE_DATA },
  globalInputs: {
    name: 'Product', sku: 'SKU-1', purchaseCost: 10, productWeight: 100,
    supplierTaxPoint: 0, supplierInvoice: 'no' as const, vatRate: 1, corporateIncomeTaxRate: 5,
  },
  siteInputs: { ...DEFAULT_SITE_INPUTS, totalRevenue: 100 },
  rateToCNY: 2,
  strings: zh.profit,
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
  onSaveTemplate: vi.fn(),
};

describe('PlatformCard strict preview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    profitMocks.calculateProfit.mockReturnValue(result);
  });

  it.each(['', '   ', '12abc'])('hides results and marks firstWeight invalid for %j', (firstWeight) => {
    const { container } = render(<PlatformCard
      {...defaultProps}
      data={{ ...DEFAULT_NODE_DATA, firstWeight } as never}
    />);

    expect(profitMocks.calculateProfit).not.toHaveBeenCalled();
    expect(document.querySelector('input[name="firstWeight"]')).toHaveAttribute('aria-invalid', 'true');
    expect(container).not.toHaveTextContent('¥50.00');
    expect(screen.queryByRole('button', { name: '查看完整利润明细' })).not.toBeInTheDocument();
    expect(screen.getByText(zh.profit.errors.inputValidationFailed)).toBeInTheDocument();
  });

  it('normalizes canonical strings before calculation and keeps firstWeight zero valid', () => {
    const { container } = render(<PlatformCard
      {...defaultProps}
      data={{ ...DEFAULT_NODE_DATA, firstWeight: '0', extraShippingFee: '2.5' } as never}
    />);

    expect(profitMocks.calculateProfit).toHaveBeenCalledWith(
      expect.objectContaining({ firstWeight: 0, extraShippingFee: 2.5 }),
      expect.objectContaining({ purchaseCost: 10 }),
      expect.objectContaining({ totalRevenue: 100 }),
      2,
      'MYR',
      { platform: 'shopee' },
    );
    expect(document.querySelector('input[name="firstWeight"]')).toHaveAttribute('aria-invalid', 'false');
    expect(container).toHaveTextContent('¥50.00');
  });

  it('does not require product identity fields for a numeric-only preview', () => {
    render(<PlatformCard
      {...defaultProps}
      globalInputs={{ ...defaultProps.globalInputs, name: '', sku: '' } as never}
    />);

    expect(profitMocks.calculateProfit).toHaveBeenCalledTimes(1);
  });

  it('shows platform funding without a seller-cost minus sign and exposes buyer payment', () => {
    const { container } = render(<PlatformCard {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: '查看完整利润明细' }));

    for (const amount of ['¥11.11', '¥33.33', '-¥22.22', '¥44.44', '¥55.56']) {
      expect(screen.getByText(amount)).toBeInTheDocument();
    }
    expect(screen.queryByText('-¥44.44')).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent('楼');
  });

  it('shows invoiced supplier tax separately without marking it as a profit deduction', () => {
    render(<PlatformCard {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: '查看完整利润明细' }));

    expect(screen.getByText('供应商税额（不计入单品利润）')).toBeInTheDocument();
    expect(screen.getByText('¥9.99')).toBeInTheDocument();
    expect(screen.queryByText('-¥9.99')).not.toBeInTheDocument();
  });

  it('renders a canonical platform coupon amount and a derived percentage', () => {
    render(<PlatformCard
      {...defaultProps}
      data={{ ...DEFAULT_NODE_DATA, platformCoupon: 20 }}
    />);

    expect(document.querySelector('input[name="platformCoupon"]')).toHaveValue('10.00');
    expect(document.querySelector('input[name="platformCouponRate"]')).toHaveValue('10.00');
  });

  it('does not overwrite a Philippine platform coupon when leaving the CNY amount without editing', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(<PlatformCard {...defaultProps} country="PHP" rateToCNY={8.05}
      data={{ ...DEFAULT_NODE_DATA, platformCoupon: 1 }} onUpdate={onUpdate} />);
    const amount = document.querySelector('input[name="platformCoupon"]')!;
    expect(amount).toHaveValue('0.12');
    fireEvent.focus(amount);
    fireEvent.blur(amount);
    expect(onUpdate).not.toHaveBeenCalled();

    rerender(<PlatformCard {...defaultProps} country="PHP" rateToCNY={8.05} useLocalCurrency
      data={{ ...DEFAULT_NODE_DATA, platformCoupon: 1 }} onUpdate={onUpdate} />);
    expect(document.querySelector('input[name="platformCoupon"]')).toHaveValue('1.00');
  });

  it('uses the settled coupon for display in both currencies', () => {
    const data = { ...DEFAULT_NODE_DATA, platformCoupon: 1.245 };
    const { rerender } = render(<PlatformCard {...defaultProps} data={data} />);
    expect(document.querySelector('input[name="platformCoupon"]')).toHaveValue('0.63');
    rerender(<PlatformCard {...defaultProps} data={data} useLocalCurrency />);
    expect(document.querySelector('input[name="platformCoupon"]')).toHaveValue('1.25');
  });

  it('stores an edited local coupon as a number before leaving the field', () => {
    const onUpdate = vi.fn();
    render(<PlatformCard {...defaultProps} useLocalCurrency onUpdate={onUpdate} />);
    const amount = document.querySelector('input[name="platformCoupon"]')!;
    fireEvent.change(amount, { target: { value: '1.245' } });
    expect(onUpdate).toHaveBeenLastCalledWith('node-1', { platformCoupon: 1.245 });
    fireEvent.blur(amount);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('refreshes the platform coupon amount after editing its percentage, local=%s', (useLocalCurrency) => {
    const Card = () => {
      const [data, setData] = React.useState({ ...DEFAULT_NODE_DATA });
      return <PlatformCard {...defaultProps} data={data} useLocalCurrency={useLocalCurrency}
        onUpdate={(_id, patch) => setData(previous => ({ ...previous, ...patch }))} />;
    };
    render(<Card />);
    const amount = document.querySelector('input[name="platformCoupon"]')!;
    fireEvent.change(amount, { target: { value: '5' } });
    fireEvent.change(document.querySelector('input[name="platformCouponRate"]')!, { target: { value: '25' } });
    expect(amount).toHaveValue(useLocalCurrency ? '50.00' : '25.00');
  });

  it('blocks a CNY coupon edit while the exchange rate is unavailable but permits the local amount', () => {
    const props = { ...defaultProps, rateToCNY: 0 };
    const { rerender } = render(<PlatformCard {...props} />);
    expect(document.querySelector('input[name="platformCoupon"]')).toBeDisabled();
    rerender(<PlatformCard {...props} useLocalCurrency />);
    expect(document.querySelector('input[name="platformCoupon"]')).toBeEnabled();
  });

  it('shows local-currency money inputs with exactly two decimals while idle', () => {
    render(<PlatformCard
      {...defaultProps}
      useLocalCurrency
      data={{ ...DEFAULT_NODE_DATA, platformCoupon: 20 }}
    />);

    expect(document.querySelector('input[name="platformCoupon"]')).toHaveValue('20.00');
  });

  it('writes only the canonical local-currency amount when the derived percentage changes', () => {
    const onUpdate = vi.fn();
    render(<PlatformCard {...defaultProps} onUpdate={onUpdate} />);

    fireEvent.change(document.querySelector('input[name="platformCouponRate"]')!, {
      target: { value: '25' },
    });

    expect(onUpdate).toHaveBeenCalledWith('node-1', { platformCoupon: 50 });
    expect(onUpdate).not.toHaveBeenCalledWith(
      'node-1',
      expect.objectContaining({ platformCouponRate: expect.anything() }),
    );
  });

  it('keeps an invalid percentage draft visible and reports it to save validation', () => {
    const onInputValidationChange = vi.fn();
    render(<PlatformCard
      {...defaultProps}
      onInputValidationChange={onInputValidationChange}
    />);
    const rateInput = document.querySelector('input[name="platformCouponRate"]')!;

    fireEvent.change(rateInput, { target: { value: '101' } });
    fireEvent.blur(rateInput);

    expect(rateInput).toHaveValue('101');
    expect(rateInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('button', { name: '查看完整利润明细' })).not.toBeInTheDocument();
    expect(onInputValidationChange).toHaveBeenLastCalledWith(
      'node-1',
      expect.objectContaining({ field: 'platformCouponRate', code: 'max', max: 100 }),
    );
  });

  it('disables percentage editing and hides the preview when zero revenue has a non-zero coupon', () => {
    render(<PlatformCard
      {...defaultProps}
      data={{ ...DEFAULT_NODE_DATA, platformCoupon: 1 }}
      siteInputs={{ ...DEFAULT_SITE_INPUTS, totalRevenue: 0 }}
    />);

    expect(document.querySelector('input[name="platformCouponRate"]')).toBeDisabled();
    expect(profitMocks.calculateProfit).not.toHaveBeenCalled();
    expect(screen.getByText(zh.profit.errors.inputValidationFailed)).toBeInTheDocument();
  });

  it.each([false, true])('explains the coupon budget error for both amount and percentage, local=%s', (useLocalCurrency) => {
    render(<PlatformCard
      {...defaultProps}
      useLocalCurrency={useLocalCurrency}
      data={{ ...DEFAULT_NODE_DATA, platformCoupon: 181 }}
      siteInputs={{ ...DEFAULT_SITE_INPUTS, totalRevenue: 100, sellerCoupon: 10 }}
    />);

    const message = '平台优惠券与卖家优惠券的合计不能超过商品售价';
    expect(document.querySelector('input[name="platformCoupon"]')).toHaveAccessibleDescription(message);
    expect(document.querySelector('input[name="platformCouponRate"]')).toHaveAccessibleDescription(message);
  });

  it('rejects negative standard fees before calculation', () => {
    render(<PlatformCard
      {...defaultProps}
      data={{ ...DEFAULT_NODE_DATA, extraShippingFee: -0.01 }}
    />);

    expect(document.querySelector('input[name="extraShippingFee"]')).toHaveAttribute('aria-invalid', 'true');
    expect(profitMocks.calculateProfit).not.toHaveBeenCalled();
  });

  it.each([true, false])('hides non-finite auxiliary conversions when local-currency mode is %s', (useLocalCurrency) => {
    const { container } = render(<PlatformCard
      {...defaultProps}
      useLocalCurrency={useLocalCurrency}
      rateToCNY={Number.MIN_VALUE}
      data={{ ...DEFAULT_NODE_DATA, baseShippingFee: Number.MAX_SAFE_INTEGER }}
    />);

    expect(container.textContent).not.toMatch(/Infinity|NaN/);
  });

  it('formats IDR result previews with zero settlement decimals', () => {
    render(<PlatformCard
      {...defaultProps}
      country="IDR"
      rateToCNY={2150}
    />);

    expect(screen.getByText('≈ 100 IDR')).toBeInTheDocument();
    expect(screen.queryByText('≈ 100.00 IDR')).not.toBeInTheDocument();
  });

  it('uses the shared positive-rate parser for both preview rate checks', () => {
    const source = readFileSync(resolve(process.cwd(), 'modules/PlatformCard.tsx'), 'utf8');

    expect(source.match(/parseCanonicalPositiveRate\(rateToCNY\)/g)).toHaveLength(2);
    expect(source).not.toContain('Number.MIN_VALUE');
    expect(source).not.toContain('parseCanonicalProfitNumber(rateToCNY');
  });
});
