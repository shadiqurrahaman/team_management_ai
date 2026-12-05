"use client";

import { useRef, useState, type ReactNode } from "react";
import type { ErrorResponse, ImportResult } from "@/lib/types";
import type { UploadKind } from "@/lib/uploads";
import { describeImport } from "../labels";

interface UploadCardProps {
  tenantId: string;
  /** Branch the file goes to (null: whole company); undefined disables uploading until one is chosen. */
  target: string | null | undefined;
  kind: UploadKind;
  icon: string;
  title: string;
  accept: string;
  children: ReactNode;
  onImported: (message: string) => void;
}

/** A connector that works by uploading an exported file (WhatsApp chat, Excel/CSV). */
export function UploadCard({ tenantId, target, kind, icon, title, accept, children, onImported }: UploadCardProps) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload() {
    if (!file || !tenantId || target === undefined) return;
    setUploading(true);
    setError(null);
    const form = new FormData();
    form.set("tenantId", tenantId);
    form.set("siteId", target ?? "");
    form.set("kind", kind);
    form.set("lastModified", String(file.lastModified));
    form.set("file", file);
    try {
      const res = await fetch("/api/connectors/upload", { method: "POST", body: form });
      if (res.status === 401) window.location.href = "/login";
      const data = (await res.json()) as ImportResult | ErrorResponse;
      if ("error" in data) {
        setError(data.error);
      } else {
        onImported(`${file.name}: ${describeImport(data)}`);
        setFile(null);
        if (input.current) input.current.value = "";
      }
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <article className="card">
      <div className="card-head">
        <span className="card-icon" aria-hidden>
          {icon}
        </span>
        <div>
          <h2>{title}</h2>
          <div className="muted">{children}</div>
        </div>
      </div>

      <div className="actions">
        <input
          ref={input}
          type="file"
          accept={accept}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError(null);
          }}
          aria-label={`${title} file`}
        />
        <button className="primary" onClick={() => void upload()} disabled={!file || uploading || !tenantId || target === undefined}>
          {uploading ? "Importing…" : "Upload"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </article>
  );
}
