import { useWords } from "./Words";
import { Link } from "react-router-dom";
import { ShoppingBag, Store } from "lucide-react";
import "./accountFooter.css";

const customer = {
  Discover: [
    ["Browse products", "/products"],
    ["Nearby stores", "/stores"],
  ],
  Purchases: [
    ["Order history", "/account/orders"],
    ["Return an item", "/account/returns"],
  ],
  "Your account": [
    ["Profile settings", "/account"],
    ["Messages", "/messages"],
    ["Customer help", "/account/support"],
  ],
};
const vendor = {
  "Store management": [
    ["Product catalog", "/vendor/products"],
    ["Stock levels", "/vendor/inventory"],
  ],
  Sales: [
    ["Manage orders", "/vendor/orders"],
    ["Sales analytics", "/vendor/analytics"],
    ["Customer ratings", "/vendor/reviews"],
    ["Payout history", "/vendor/settlements"],
  ],
  "Your business": [
    ["Store preferences", "/vendor/store-settings"],
    ["Messages", "/messages"],
    ["Vendor help", "/vendor/support"],
  ],
};
const guest = {
  "For customers": [
    ["Customer login", "/login"],
    ["Join LocalKart", "/register"],
  ],
  "For vendors": [
    ["Vendor login", "/login?role=vendor"],
    ["Register a store", "/register?role=vendor"],
  ],
};

export function AccountFooter({
  role,
  vendorEntry,
}: {
  role?: "vendor" | "customer";
  vendorEntry: boolean;
}) {
  const t = useWords();
  const seller = role ? role === "vendor" : vendorEntry;
  const Icon = seller ? Store : ShoppingBag;
  const groups = role ? (seller ? vendor : customer) : guest;
  return (
    <footer className={"accountFooter" + (seller ? " sellerFooter" : "")}>
      <div className="footerGrid">
        <div className="footerIntro">
          <Link to={role === "vendor" ? "/vendor/dashboard" : "/"}>
            <Icon size={24} />
            LocalKart
          </Link>
          <span>
            {t(
              seller
                ? "Seller tools"
                : role
                  ? "Customer account"
                  : "Local marketplace",
            )}
          </span>
        </div>
        {Object.entries(groups).map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <b>{t(title)}</b>
            {links.map(([label, to]: string[]) => (
              <Link key={to} to={to}>
                {t(label)}
              </Link>
            ))}
          </nav>
        ))}
      </div>
      <div className="footerBase">© {new Date().getFullYear()} LocalKart</div>
    </footer>
  );
}
