import { useState } from "react";
import { Download } from "lucide-react";
export default function ExcelButton({
  name,
  rows,
}: {
  name: string;
  rows: Record<string, string | number>[];
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  async function download() {
    setBusy(true);
    setError(false);
    try {
      const { default: write } = await import("write-excel-file/browser");
      const keys = Object.keys(rows[0]);
      const header = keys.map((value) => ({
        value,
        type: String,
        fontWeight: "bold" as const,
        backgroundColor: "#303064",
        color: "#FFFFFF",
      }));
      await write([header, ...rows.map((row) => keys.map((k) => row[k]))], {
        sheet: name,
        stickyRowsCount: 1,
        columns: keys.map((k) => ({
          width: Math.min(
            48,
            rows.reduce(
              (w, row) => Math.max(w, String(row[k]).length + 2),
              Math.max(k.length + 3, 16),
            ),
          ),
        })),
      }).toFile(
        "LocalKart-" +
          name +
          "-" +
          new Date().toISOString().slice(0, 10) +
          ".xlsx",
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" disabled={busy || !rows.length} onClick={download}>
        <Download size={16} />{" "}
        {busy ? "Preparing file…" : "Export " + name + " to Excel"}
      </button>
      {error && (
        <span role="alert">Couldn’t create the spreadsheet. Try again.</span>
      )}
    </>
  );
}
