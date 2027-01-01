import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { useSession } from "../../app/SessionContext";
import { useCustomAlert } from "../../components/ui/CustomAlertService";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import { apiRequest } from "../../shared/api";

const FEATURE_AREAS = [
  "Overview & Dashboard",
  "Transactions & Imports",
  "Loans & Recovery",
  "Split & Agreements",
  "Groups & Direct Messages",
  "Community Feed & Blogs",
  "Notes & Reminders",
  "Finubria AI",
  "Profile & Verification",
  "Other",
];

type Props = {
  open: boolean;
  onClose: () => void;
};

export function FeedbackModal({ open, onClose }: Props) {
  const { user, csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const location = useLocation();
  const [featureArea, setFeatureArea] = useState(FEATURE_AREAS[0]);
  const [feedbackType, setFeedbackType] = useState<"bug" | "ux" | "feature" | "other">("bug");
  const [message, setMessage] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useModalScrollLock(open, onClose);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim()) {
      showAlert("Please share a short description of your feedback or issue.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ detail: string }>("/complaints/feedback/", {
        method: "POST",
        csrfToken,
        body: {
          feature_area: featureArea,
          feedback_type: feedbackType,
          message: message.trim(),
          contact_email: !user && contactEmail.trim() ? contactEmail.trim() : "",
          page_path: location.pathname,
        },
      });
      showAlert(res.detail || "Thank you! Your feedback has been sent.", "success");
      setMessage("");
      setContactEmail("");
      onClose();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not submit feedback.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ds-modal" style={{ width: "min(100%, 460px)" }}>
        <div className="ds-modal-header">
          <h2 id="feedback-modal-title">Send feedback</h2>
          <button className="icon-close-button" type="button" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <form className="ds-modal-form" data-ignore-unsaved="true" onSubmit={(e) => void handleSubmit(e)}>
          <div className="ds-modal-body" style={{ display: "grid", gap: 12 }}>
            <label className="form-field">
              <span>Which feature or area?</span>
              <select value={featureArea} onChange={(e) => setFeatureArea(e.target.value)}>
                {FEATURE_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </label>

            <label className="form-field">
              <span>Type</span>
              <select
                value={feedbackType}
                onChange={(e) => setFeedbackType(e.target.value as "bug" | "ux" | "feature" | "other")}
              >
                <option value="bug">Bug / Something broken</option>
                <option value="ux">UI / Experience improvement</option>
                <option value="feature">Feature request</option>
                <option value="other">General feedback</option>
              </select>
            </label>

            <label className="form-field">
              <span>Details / Comments</span>
              <textarea
                rows={4}
                maxLength={2500}
                placeholder="Tell us what happened or what you'd love to see improved…"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
            </label>

            {!user && (
              <label className="form-field">
                <span>Your email (optional, if you'd like a reply)</span>
                <input
                  type="email"
                  placeholder="you@example.com"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="ds-modal-footer">
            <button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={submitting || !message.trim()}>
              {submitting ? "Sending…" : "Submit feedback"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
