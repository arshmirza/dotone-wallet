import { getDotMarketAsset } from "../market/dotmarket";

export function MarketStatus() {
  return <section className="network-strip">
    <div><span className="section-kicker">DOTMARKET</span><strong>قیمت و لوگوی دارایی‌ها</strong><small>اتصال فقط پس از تأیید API رسمی فعال می‌شود.</small></div>
    <div className="network-stat"><small>وضعیت قیمت DOTO</small><b>UNAVAILABLE</b></div>
    <div className="network-stat"><small>منبع</small><b>DotMarket</b></div>
    <div className="network-stat"><small>دلیل</small><b>API در حال بررسی</b></div>
  </section>;
}
