import { createPortal } from "react-dom";
import { useModalScrollLock } from "./useModalScrollLock";

export type PreviewMediaItem = {
  name: string;
  mime: string;
  dataUrl: string;
};

type Props = {
  media: PreviewMediaItem | null;
  onClose: () => void;
};

export function MediaPreviewModal({ media, onClose }: Props) {
  useModalScrollLock(Boolean(media), onClose);

  if (!media) return null;

  const isImage = media.mime.startsWith("image/") || media.dataUrl.startsWith("data:image/");
  const isPdf = media.mime === "application/pdf" || media.dataUrl.startsWith("data:application/pdf");

  function handleDownload() {
    if (!media) return;
    const link = document.createElement("a");
    link.href = media.dataUrl;
    link.download = media.name || (isPdf ? "document.pdf" : "image");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return createPortal(
    <div
      className="ds-modal-backdrop media-preview-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${media.name || "attachment"}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ds-modal media-preview-modal">
        <div className="ds-modal-header">
          <h2 style={{ fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {media.name || "Attachment preview"}
          </h2>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button type="button" className="secondary-button" onClick={handleDownload}>
              Download
            </button>
            <button
              className="icon-close-button"
              type="button"
              aria-label="Close preview"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>
        <div className="ds-modal-body media-preview-body">
          {isImage ? (
            <img src={media.dataUrl} alt={media.name || "Preview"} className="media-preview-img" />
          ) : isPdf ? (
            <object
              data={media.dataUrl}
              type="application/pdf"
              className="media-preview-pdf"
              aria-label={media.name || "PDF preview"}
            >
              <div style={{ textAlign: "center", padding: 24 }}>
                <p>PDF preview isn't supported inline on this browser.</p>
                <button type="button" className="primary-button" onClick={handleDownload}>
                  Download PDF
                </button>
              </div>
            </object>
          ) : (
            <div style={{ textAlign: "center", padding: 24 }}>
              <p>Preview isn't available for this file type ({media.mime || "file"}).</p>
              <button type="button" className="primary-button" onClick={handleDownload}>
                Download file
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
