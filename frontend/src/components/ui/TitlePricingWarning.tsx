import { titleLooksInternal } from '../../lib/naming';

export function TitlePricingWarning({ value }: { value: string }) {
  if (!titleLooksInternal(value)) return null;
  return (
    <div className="alert alert-a" role="status" style={{ padding: '8px 12px', fontSize: 12, marginTop: 8 }}>
      This name is shown to the client and looks like it includes internal pricing (a dollar amount, /SF, “per sq”,
      profit, margin, or target). Move that part to the internal title.
    </div>
  );
}
