import ExcelButton from "./ExcelButton";
import { useEffect, useState } from "react";
import {
  AreaChart,
  Area,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { Link } from "react-router-dom";
import { Download, TrendingUp } from "lucide-react";
import { money } from "./Activity";
import type { Request } from "./marketTypes";
import "./analytics.css";
type Rank = { name: string; value: number };
type Summary = {
  admin: boolean;
  users: number;
  shops: number;
  approved: number;
  pending: number;
  orders: number;
  completed: number;
  cancelled: number;
  open: number;
  products: number;
  low: { sku: string; left: number }[];
  gmv: number;
  discount: number;
  commission: number;
  revenue: number;
  delivery: number;
  refunds: number;
  net: number;
  unsettled: number;
  average: number;
  refundsPending: number;
  flagged: number;
  trend: { day: string; value: number }[];
  best: Rank[];
  stores: Rank[];
  categories: Rank[];
  growth: { _id: string; count: number }[];
  rows: Record<string, string | number>[];
};
const amounts = [
  "subtotal",
  "discount",
  "delivery",
  "commission",
  "net",
  "refunded",
];
function exportRows(rows: Summary["rows"]) {
  const clean = (v: string | number) => {
    const s = String(v);
    return (
      '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
    );
  };
  const csv = [
    Object.keys(rows[0]).map((k) => (amounts.includes(k) ? k + " (paise)" : k)),
    ...rows.map((r) => Object.values(r)),
  ]
    .map((row) => row.map(clean).join(","))
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "localkart-sales.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function Ranking({
  title,
  rows,
  units = false,
}: {
  title: string;
  rows: Rank[];
  units?: boolean;
}) {
  return (
    <div className="insight">
      <h3>{title}</h3>
      {!rows.length && <p>No records yet.</p>}
      {rows.slice(0, 5).map((r) => (
        <div key={r.name} className="rank">
          <div className="activityRow">
            <span>{r.name}</span>
            <b>{units ? r.value : money(r.value)}</b>
          </div>
          <div>
            <i
              style={{
                width:
                  (100 * r.value) / Math.max(1, ...rows.map((x) => x.value)) +
                  "%",
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
export default function Analytics({
  role,
  request,
}: {
  role: string;
  request: Request;
}) {
  const [period, choosePeriod] = useState("");
  const [data, set] = useState<Summary>(),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    const load = () =>
      request<Summary>(
        "/" + role + "/analytics" + (period ? "?days=" + period : ""),
      )
        .then((r) => {
          if (live) {
            set(r);
            fail("");
          }
        })
        .catch((e) => {
          if (live) fail(e.message);
        });
    void load();
    window.addEventListener("lk-activity", load);
    return () => {
      live = false;
      window.removeEventListener("lk-activity", load);
    };
  }, [role, period]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Loading sales…</p>;
  const d = data;
  const metrics = d.admin
    ? {
        "Registered users": d.users,
        "Store applications": d.shops,
        "Approved stores": d.approved,
        "Pending approval": d.pending,
        "Active listings": d.products,
        "Payment reviews": d.flagged,
        "Pending refunds": d.refundsPending,
        "Vendor net": money(d.net),
      }
    : {
        "Open orders": d.open,
        Completed: d.completed,
        Cancelled: d.cancelled,
        "Not settled": money(d.unsettled),
        "Active listings": d.products,
        "Low stock": d.low.filter((p) => p.left > 0).length,
        "Out of stock": d.low.filter((p) => !p.left).length,
        "Average order": money(d.average),
      };
  return (
    <div className="analytics">
      <div className="activityRow">
        <h1>{d.admin ? "Marketplace overview" : "Sales overview"}</h1>
        {!d.admin && (
          <label>
            Sales period{" "}
            <select
              value={period}
              onChange={(e) => {
                set(undefined);
                choosePeriod(e.target.value);
              }}
            >
              <option value="">All time</option>
              {[7, 30, 90].map((n) => (
                <option key={n} value={n}>
                  Last {n} days
                </option>
              ))}
            </select>
          </label>
        )}
        <ExcelButton
          name="sales"
          rows={d.rows.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([k, v]) =>
                amounts.includes(k) ? [k + " (INR)", Number(v) / 100] : [k, v],
              ),
            ),
          )}
        />
        <button disabled={!d.rows.length} onClick={() => exportRows(d.rows)}>
          <Download size={16} /> Export sales CSV
        </button>
      </div>
      <div className="metrics">
        {Object.entries({
          "Paid orders": d.orders,
          "Merchandise value": money(d.gmv),
          "Sales after discounts": money(d.revenue - d.delivery),
          [d.admin ? "Commission revenue" : "Net earnings"]: money(
            d.admin ? d.commission : d.net,
          ),
          ...metrics,
        }).map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <div className="insights">
        <div className="insight">
          <h3>
            <TrendingUp size={20} /> Sales by payment date
          </h3>
          <p>INR including delivery · Excludes cancellations · UTC</p>
          {d.trend.length ? (
            <div style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={d.trend.map((t) => ({ ...t, sales: t.value / 100 }))}
                >
                  <CartesianGrid vertical={false} stroke="#eceef6" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis width={55} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="linear"
                    dataKey="sales"
                    dot
                    strokeWidth={3}
                    stroke="#5147de"
                    fill="#e1deff"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p>Sales appear here once an order is paid.</p>
          )}
          <p>
            Discounts {money(d.discount)} · Delivery {money(d.delivery)} ·
            Commission {money(d.commission)} · Refunded {money(d.refunds)}
          </p>
        </div>
        <Ranking title="Best sellers · units" rows={d.best} units />
        {d.admin && (
          <>
            <Ranking title="Top stores · sales" rows={d.stores} />
            <Ranking
              title="Categories · merchandise value"
              rows={d.categories}
            />
            <Ranking
              title="New accounts by month"
              rows={d.growth.map((g) => ({ name: g._id, value: g.count }))}
              units
            />
          </>
        )}
      </div>
      {!d.admin && d.low.length > 0 && (
        <Link to="/vendor/inventory?stock=restock">
          {d.low.length} listings need restocking →
        </Link>
      )}
    </div>
  );
}
