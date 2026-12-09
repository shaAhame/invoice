"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PAYMENT_MODES, PRICING_MODES, VAT_RATE, SSCL_RATE } from "../lib/branches";
import LogoutButton from "./components/LogoutButton";

const BRANCH_OPTIONS = [
  { value: "prime", label: "iDealz Prime" },
  { value: "liberty", label: "iDealz Liberty" },
  { value: "marino", label: "iDealz Marino" },
];

function emptyItem() {
  return { id: Math.random().toString(36).slice(2), description: "", serialNo: "", qty: "1", unitPrice: "", pricingMode: "vat" };
}

// Keeps only digits (and a single decimal point for prices), then strips
// leading zeros — e.g. typing "09" becomes "9", "099999" becomes "99999".
function sanitizeNumeric(value, allowDecimal) {
  let cleaned = allowDecimal ? value.replace(/[^0-9.]/g, "") : value.replace(/[^0-9]/g, "");
  if (allowDecimal) {
    const parts = cleaned.split(".");
    cleaned = parts.shift() + (parts.length ? "." + parts.join("") : "");
  }
  if (cleaned === "") return cleaned;
  const [intPart, ...rest] = cleaned.split(".");
  const strippedInt = /^0+$/.test(intPart) ? "0" : intPart.replace(/^0+(?=\d)/, "");
  return rest.length ? `${strippedInt}.${rest.join("")}` : strippedInt;
}

// isAdmin: true -> can pick any branch. false -> locked to lockedBranchKey ("prime"/"liberty"/"marino").
export default function NewInvoiceForm({ isAdmin, lockedBranchKey }) {
  const router = useRouter();
  const [branch, setBranch] = useState(isAdmin ? "prime" : lockedBranchKey);
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualInvoiceNo, setManualInvoiceNo] = useState("");
  const [purchaserName, setPurchaserName] = useState("");
  const [purchaserAddress, setPurchaserAddress] = useState("");
  const [purchaserTp, setPurchaserTp] = useState("");
  const [purchaserTin, setPurchaserTin] = useState("");
  const [additionalInfoList, setAdditionalInfoList] = useState([""]);
  const [paymentMode, setPaymentMode] = useState(PAYMENT_MODES[0]);
  const [discount, setDiscount] = useState("0");
  const [items, setItems] = useState([emptyItem()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const updateItem = (id, field, value) => {
    let cleanValue = value;
    if (field === "qty") cleanValue = sanitizeNumeric(value, false);
    if (field === "unitPrice") cleanValue = sanitizeNumeric(value, true);
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, [field]: cleanValue } : it)));
  };
  const addItem = () => setItems((prev) => [...prev, emptyItem()]);
  const removeItem = (id) => setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));

  // Three pricing scenarios per item, picked with the "Pricing" dropdown on that row:
  //   mrp      -> price already includes 18% VAT (split it out)
  //   vat      -> price is before tax, add 18% VAT on top
  //   sscl_vat -> price is before tax, add SSCL 2.5% first, then 18% VAT on (base + SSCL)
  const rows = items.map((it) => {
    const qty = Number(it.qty) || 0;
    const unitPrice = Number(it.unitPrice) || 0;
    const lineRaw = qty * unitPrice;
    let lineExclusive, lineSscl, lineVat, lineInclusive;

    if (it.pricingMode === "mrp") {
      lineInclusive = lineRaw;
      lineExclusive = lineRaw / (1 + VAT_RATE);
      lineSscl = 0;
      lineVat = lineInclusive - lineExclusive;
    } else if (it.pricingMode === "sscl_vat") {
      lineExclusive = lineRaw;
      lineSscl = lineExclusive * SSCL_RATE;
      lineVat = (lineExclusive + lineSscl) * VAT_RATE;
      lineInclusive = lineExclusive + lineSscl + lineVat;
    } else {
      lineExclusive = lineRaw;
      lineSscl = 0;
      lineVat = lineExclusive * VAT_RATE;
      lineInclusive = lineExclusive + lineVat;
    }

    return { ...it, qty, unitPrice, lineExclusive, lineSscl, lineVat, lineInclusive };
  });

  const totalExclusive = rows.reduce((s, r) => s + r.lineExclusive, 0);
  const ssclAmount = rows.reduce((s, r) => s + r.lineSscl, 0);
  const vatAmount = rows.reduce((s, r) => s + r.lineVat, 0);
  const discountVal = Number(discount) || 0;
  const totalAmount = totalExclusive + ssclAmount + vatAmount - discountVal;

  const fmt = (n) => (isFinite(n) ? n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00");

  const handleSubmit = async () => {
    setError("");
    const validItems = rows.filter((r) => r.description.trim() && r.qty > 0 && r.unitPrice > 0);
    if (validItems.length === 0) {
      setError("Add at least one item with a description, quantity and price.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch,
          invoiceDate,
          manualInvoiceNo,
          purchaserName,
          purchaserAddress,
          purchaserTp,
          purchaserTin,
          additionalInfo: additionalInfoList.map((n) => n.trim()).filter(Boolean).join("\n"),
          paymentMode,
          discount: discountVal,
          items: validItems.map((r) => ({
            description: r.description,
            serialNo: r.serialNo,
            qty: r.qty,
            unitPrice: r.unitPrice,
            pricingMode: r.pricingMode,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save invoice");
      router.push(`/invoice/${data.id}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const lockedLabel = lockedBranchKey ? BRANCH_OPTIONS.find((b) => b.value === lockedBranchKey)?.label : "";

  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "16px" }}>
      <div className="header-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h1 style={{ fontSize: 20 }}>New Tax Invoice</h1>
        <div className="header-actions" style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {isAdmin && <a href="/admin/passwords" style={{ fontSize: 14, color: "#2563eb" }}>Manage Passwords</a>}
          <a href="/invoices" style={{ fontSize: 14, color: "#2563eb" }}>Dashboard →</a>
          <LogoutButton />
        </div>
      </div>

      <div className="responsive-grid" style={{ ...card, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div>
          <label style={label}>Branch</label>
          {isAdmin ? (
            <select style={input} value={branch} onChange={(e) => setBranch(e.target.value)}>
              {BRANCH_OPTIONS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
          ) : (
            <div style={{ ...input, background: "#f3f4f6", color: "#111" }}>{lockedLabel}</div>
          )}
        </div>
        <div>
          <label style={label}>Invoice Date</label>
          <input
            style={input}
            type="date"
            value={invoiceDate}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setInvoiceDate(e.target.value)}
          />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label style={label}>Invoice Number (optional — leave blank to auto-generate)</label>
          <input
            style={input}
            value={manualInvoiceNo}
            onChange={(e) => setManualInvoiceNo(e.target.value)}
            placeholder="e.g. 26SEP-IDPR-00150 — leave blank to auto-number as usual"
          />
        </div>
      </div>

      <div className="responsive-grid" style={{ ...card, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div>
          <label style={label}>Purchaser Name (optional)</label>
          <input style={input} value={purchaserName} onChange={(e) => setPurchaserName(e.target.value)} placeholder="e.g. Cash Sale / Customer name" />
        </div>
        <div>
          <label style={label}>Purchaser Phone (optional)</label>
          <input style={input} value={purchaserTp} onChange={(e) => setPurchaserTp(e.target.value)} />
        </div>
        <div>
          <label style={label}>Purchaser TIN (optional)</label>
          <input style={input} value={purchaserTin} onChange={(e) => setPurchaserTin(e.target.value)} placeholder="e.g. 123456789-7000" />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label style={label}>Purchaser Address (optional)</label>
          <input style={input} value={purchaserAddress} onChange={(e) => setPurchaserAddress(e.target.value)} />
        </div>
      </div>

      <div style={card}>
        <label style={label}>Items</label>
        <p style={{ fontSize: 12, color: "#666", marginTop: -2, marginBottom: 8 }}>
          Pick a <b>Pricing</b> option per item: <b>MRP</b> if the price already includes 18% VAT,
          <b> + VAT 18%</b> if it's before tax, or <b> + SSCL 2.5% + VAT 18%</b> to add both taxes on top of the price before tax.
        </p>
        <div className="table-scroll">
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8, minWidth: 900 }}>
            <thead>
              <tr style={{ textAlign: "left", fontSize: 12, color: "#555" }}>
                <th style={th}>Description</th>
                <th style={th}>Qty</th>
                <th style={th}>Pricing</th>
                <th style={th}>Unit Price</th>
                <th style={th}>Excl. VAT</th>
                <th style={th}>SSCL (2.5%)</th>
                <th style={th}>VAT (18%)</th>
                <th style={th}>Line Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={td}>
                    <input style={cellInput} value={r.description} onChange={(e) => updateItem(r.id, "description", e.target.value)} placeholder="Item name" />
                    <textarea
                      rows={Math.max(2, (r.serialNo || "").split("\n").length)}
                      style={{ ...cellInput, marginTop: 4, fontSize: 12, color: "#555", resize: "vertical" }}
                      value={r.serialNo}
                      onChange={(e) => updateItem(r.id, "serialNo", e.target.value)}
                      placeholder={"Serial / IMEI Nos. (optional)\nOne per line"}
                    />
                  </td>
                  <td style={td}><input style={{ ...cellInput, width: 60 }} type="text" inputMode="numeric" value={r.qty} onChange={(e) => updateItem(r.id, "qty", e.target.value)} /></td>
                  <td style={td}>
                    <select style={{ ...cellInput, width: 150 }} value={r.pricingMode} onChange={(e) => updateItem(r.id, "pricingMode", e.target.value)}>
                      {PRICING_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  </td>
                  <td style={td}><input style={{ ...cellInput, width: 110 }} type="text" inputMode="decimal" value={r.unitPrice} onChange={(e) => updateItem(r.id, "unitPrice", e.target.value)} placeholder="60000" /></td>
                  <td style={{ ...td, fontSize: 13 }}>{fmt(r.lineExclusive)}</td>
                  <td style={{ ...td, fontSize: 13 }}>{fmt(r.lineSscl)}</td>
                  <td style={{ ...td, fontSize: 13 }}>{fmt(r.lineVat)}</td>
                  <td style={{ ...td, fontSize: 13, fontWeight: 600 }}>{fmt(r.lineInclusive)}</td>
                  <td style={td}><button onClick={() => removeItem(r.id)} style={removeBtn}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={addItem} style={addBtn}>+ Add item</button>
      </div>

      <div className="responsive-grid" style={{ ...card, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div>
          <label style={label}>Discount (Rs., optional — subtracted from the final total)</label>
          <input style={input} type="text" inputMode="decimal" value={discount} onChange={(e) => setDiscount(sanitizeNumeric(e.target.value, true))} />
        </div>
        <div>
          <label style={label}>Mode of Payment</label>
          <select style={input} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
            {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label style={label}>Additional Information (optional)</label>
          {additionalInfoList.map((note, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <input
                style={input}
                value={note}
                onChange={(e) => {
                  const next = [...additionalInfoList];
                  next[i] = e.target.value;
                  setAdditionalInfoList(next);
                }}
                placeholder="e.g. Warranty period, delivery note, etc."
              />
              {additionalInfoList.length > 1 && (
                <button
                  type="button"
                  onClick={() => setAdditionalInfoList(additionalInfoList.filter((_, idx) => idx !== i))}
                  style={removeBtn}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => setAdditionalInfoList([...additionalInfoList, ""])} style={addBtn}>
            + Add another note
          </button>
        </div>
      </div>

      <div style={{ ...card, background: "#fafafa" }}>
        <Row label="Total Value of Supply (excl. tax)" value={fmt(totalExclusive)} />
        {ssclAmount > 0 && <Row label="SSCL (2.5%)" value={fmt(ssclAmount)} />}
        <Row label="VAT Amount (18%)" value={fmt(vatAmount)} />
        <Row label="Discount" value={fmt(discountVal)} />
        <Row label="Total Amount including VAT" value={fmt(totalAmount)} bold />
      </div>

      {error && <p style={{ color: "#dc2626", fontSize: 14 }}>{error}</p>}

      <button onClick={handleSubmit} disabled={saving} style={submitBtn}>
        {saving ? "Saving..." : "Generate Invoice"}
      </button>
    </main>
  );
}

function Row({ label, value, bold }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontWeight: bold ? 700 : 400, fontSize: bold ? 16 : 14 }}>
      <span>{label}</span>
      <span>Rs. {value}</span>
    </div>
  );
}

const card = { background: "#fff", borderRadius: 10, padding: 16, marginBottom: 14, boxShadow: "0 1px 3px rgba(0,0,0,0.08)" };
const label = { display: "block", fontSize: 12, fontWeight: 600, color: "#444", marginBottom: 6 };
const input = { width: "100%", padding: "10px 10px", borderRadius: 6, border: "1px solid #ddd", fontSize: 16, boxSizing: "border-box" };
const th = { padding: "4px 6px", borderBottom: "1px solid #eee" };
const td = { padding: "4px 6px", borderBottom: "1px solid #f2f2f2" };
const cellInput = { width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #ddd", fontSize: 15, boxSizing: "border-box" };
const addBtn = { marginTop: 10, background: "none", border: "1px dashed #999", borderRadius: 6, padding: "8px 14px", cursor: "pointer", fontSize: 13 };
const removeBtn = { background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 16 };
const submitBtn = { width: "100%", padding: "14px", background: "#111827", color: "#fff", border: "none", borderRadius: 8, fontSize: 16, fontWeight: 600, cursor: "pointer", marginBottom: 40 };
