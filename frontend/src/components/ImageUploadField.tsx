import { ChangeEvent, useState } from "react";
import { Loader2, Upload, X } from "lucide-react";

type ImageUploadFieldProps = {
  id: string;
  label: string;
  alt: string;
  value: string;
  onChange: (url: string) => void;
  onUpload: (file: File) => Promise<{ url: string; provider: string }>;
  emptyLabel?: string;
  replaceLabel?: string;
};

export const ImageUploadField = ({
  id,
  label,
  alt,
  value,
  onChange,
  onUpload,
  emptyLabel = "Choose image",
  replaceLabel = "Replace image"
}: ImageUploadFieldProps): JSX.Element => {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setUploadError("Image must be 2 MB or smaller.");
      return;
    }
    setUploadError("");
    setUploading(true);
    void onUpload(file)
      .then(({ url }) => onChange(url))
      .catch((err: unknown) => {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          "Image upload failed. Try a smaller PNG or JPG.";
        setUploadError(msg);
      })
      .finally(() => setUploading(false));
  };

  return (
    <div className="min-w-0">
      <label className="text-xs font-medium text-slate-300 block mb-1" htmlFor={id}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <label
          htmlFor={id}
          className="flex-1 flex items-center justify-center gap-2 bg-slate-900 border border-dashed border-slate-600 hover:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-slate-200 cursor-pointer transition"
        >
          {uploading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
              <span>Uploading to cloud storage…</span>
            </>
          ) : (
            <>
              <Upload className="w-3.5 h-3.5 text-sky-400" />
              <span>{value ? replaceLabel : emptyLabel}</span>
            </>
          )}
          <input
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/jpg,image/webp"
            className="sr-only"
            disabled={uploading}
            onChange={handleFileChange}
          />
        </label>
        {value ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <img
              src={value}
              alt={alt}
              className="h-8 w-12 rounded border border-slate-700 bg-white object-contain p-0.5"
            />
            <button
              type="button"
              onClick={() => onChange("")}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
              title="Remove image"
              aria-label={`Remove ${alt.toLowerCase()}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}
      </div>
      {uploadError ? (
        <p className="text-[11px] text-rose-400 mt-1">{uploadError}</p>
      ) : value ? (
        <p className="text-[10px] text-slate-400 mt-1 truncate font-mono" title={value}>
          {value.startsWith("data:") ? "Uploaded (inline image)" : value}
        </p>
      ) : null}
    </div>
  );
};
