"use client";

import { useRef, useState } from "react";

interface ImportResult {
  imported: number;
  failed: { row: number; reason: string }[];
}

/**
 * Bulk CSV import used by Parts, Services, Demo services and Machine models: choose a
 * file, see its name, then press Upload. Shows the imported/failed summary afterwards.
 */
export default function CsvImportControl({
  id,
  label,
  endpoint,
  sampleHref,
  onImported,
}: {
  id: string;
  label: string;
  endpoint: string;
  sampleHref: string;
  onImported: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleChoose(e: React.ChangeEvent<HTMLInputElement>) {
    setFile(e.target.files?.[0] ?? null);
    setResult(null);
    setError(null);
  }

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    setResult(null);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(endpoint, { method: "POST", body: formData });
      if (res.ok) {
        setResult(await res.json());
        onImported();
        setFile(null);
        if (inputRef.current) inputRef.current.value = "";
      } else {
        setError("Could not import this file. Check it is a CSV with the columns shown.");
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="csv-import">
      <label htmlFor={id}>{label}</label>
      <div className="csv-import__row">
        <input id={id} ref={inputRef} type="file" accept=".csv,text/csv" onChange={handleChoose} />
        <button type="submit" onClick={handleUpload} disabled={!file || uploading}>
          {uploading ? "Uploading…" : "Upload"}
        </button>
      </div>
      <a href={sampleHref} download={sampleHref.split("/").pop()}>
        Download sample CSV
      </a>
      {result && (
        <p role="status">
          Imported {result.imported} row{result.imported === 1 ? "" : "s"}.{" "}
          {result.failed.length > 0 &&
            `${result.failed.length} row(s) failed: ${result.failed.map((f) => `row ${f.row} (${f.reason})`).join(", ")}`}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
