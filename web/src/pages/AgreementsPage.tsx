import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useSession } from "../app/SessionContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { MoneyField } from "../components/ui/FormField";
import { MediaPreviewModal, type PreviewMediaItem } from "../components/ui/MediaPreviewModal";
import { apiRequest } from "../shared/api";
import { formatMoney } from "../shared/formatters";
import { getSwr, setSwr } from "../shared/swrCache";

type MutualAgreementItem = {
  id: string;
  display_id: string;
  title: string;
  agreement_mode: "physical" | "virtual";
  direction: "initiator_paid" | "counterparty_paid";
  amount: string;
  currency: string;
  transaction_date: string;
  terms: string;
  reference_note: string;
  status: "pending" | "mutually_agreed" | "rejected" | "cancelled";
  is_external: boolean;
  external_name: string;
  external_pan_masked: string;
  external_description: string;
  has_external_photo: boolean;
  initiator_username: string;
  initiator_name: string;
  counterparty_username: string;
  counterparty_name: string;
  is_initiator: boolean;
  initiator_approved_at: string | null;
  counterparty_approved_at: string | null;
  rejection_reason: string;
  can_respond: boolean;
  can_cancel: boolean;
};

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function AgreementsPage() {
  const { csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const [items, setItems] = useState<MutualAgreementItem[]>(
    () => getSwr<MutualAgreementItem[]>("agreements") ?? [],
  );
  const [loading, setLoading] = useState(() => !getSwr<MutualAgreementItem[]>("agreements"));
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [previewMedia, setPreviewMedia] = useState<PreviewMediaItem | null>(null);

  const [partyMode, setPartyMode] = useState<"member" | "external">("member");
  const [username, setUsername] = useState("");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"physical" | "virtual">("virtual");
  const [direction, setDirection] = useState<"initiator_paid" | "counterparty_paid">("initiator_paid");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [terms, setTerms] = useState("");

  // External verification fields (outside app)
  const [extName, setExtName] = useState("");
  const [extPan, setExtPan] = useState("");
  const [extDesc, setExtDesc] = useState("");
  const [extPhoto, setExtPhoto] = useState<string>("");
  const [extPhotoMime, setExtPhotoMime] = useState<string>("image/jpeg");
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  async function startCamera(nextFacing: "environment" | "user" = facingMode) {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        showAlert("Camera access is not available on this device. Use Upload photo instead.", "warning");
        return;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing } },
        audio: false,
      });
      streamRef.current = stream;
      setFacingMode(nextFacing);
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      showAlert("Camera permission denied. Allow camera access or upload a photo.", "warning");
    }
  }

  function toggleCameraFacing() {
    const next = facingMode === "environment" ? "user" : "environment";
    void startCamera(next);
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    const width = Math.min(960, video.videoWidth || 640);
    const height = Math.round((width / (video.videoWidth || 640)) * (video.videoHeight || 480));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    setExtPhoto(dataUrl);
    setExtPhotoMime("image/jpeg");
    stopCamera();
    showAlert("Verification photo captured.", "success");
  }

  function handleFileFallback(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      showAlert("Photo must be 3 MB or smaller.", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setExtPhoto(String(reader.result || ""));
      setExtPhotoMime(file.type || "image/jpeg");
    };
    reader.readAsDataURL(file);
  }

  const load = useCallback(async () => {
    const hasCache = Boolean(getSwr<MutualAgreementItem[]>("agreements"));
    if (!hasCache) setLoading(true);
    try {
      const data = await apiRequest<MutualAgreementItem[]>("/agreements/");
      setItems(data);
      setSwr("agreements", data);
    } catch (err) {
      if (!hasCache) {
        showAlert(err instanceof Error ? err.message : "Could not load mutual agreements.", "error");
      }
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !amount) return;

    const isExternal = partyMode === "external";
    if (isExternal) {
      if (!extName.trim()) {
        showAlert("Enter the person's full name.", "warning");
        return;
      }
      if (!PAN_RE.test(extPan.trim().toUpperCase())) {
        showAlert("Enter a valid PAN number (format: ABCDE1234F).", "warning");
        return;
      }
      if (!extDesc.trim()) {
        showAlert("Add a description for the external verification.", "warning");
        return;
      }
      if (!extPhoto) {
        showAlert("Capture or upload a verification photo.", "warning");
        return;
      }
    } else if (!username.trim()) {
      showAlert("Enter the Finubria member's @username.", "warning");
      return;
    }

    setCreating(true);
    try {
      const body = isExternal
        ? {
            is_external: true,
            external_name: extName.trim(),
            external_pan: extPan.trim().toUpperCase(),
            external_description: extDesc.trim(),
            external_photo_data: extPhoto,
            external_photo_mime: extPhotoMime,
            title: title.trim(),
            amount,
            agreement_mode: mode,
            direction,
            transaction_date: txDate,
            terms: terms.trim(),
          }
        : {
            is_external: false,
            counterparty_username: username.trim().replace(/^@/, ""),
            title: title.trim(),
            amount,
            agreement_mode: mode,
            direction,
            transaction_date: txDate,
            terms: terms.trim(),
          };
      const created = await apiRequest<MutualAgreementItem>("/agreements/", {
        method: "POST",
        csrfToken,
        body,
      });
      setItems((curr) => [created, ...curr]);
      setUsername("");
      setTitle("");
      setAmount("");
      setTerms("");
      setExtName("");
      setExtPan("");
      setExtDesc("");
      setExtPhoto("");
      showAlert(
        isExternal
          ? `Externally verified agreement ${created.display_id} saved securely!`
          : `Mutual agreement ${created.display_id} sent for approval!`,
        "success",
      );
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not create agreement.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleRespond(id: string, action: "approve" | "reject" | "cancel", reason = "") {
    setBusyId(id);
    try {
      const updated = await apiRequest<MutualAgreementItem>(`/agreements/${id}/respond/`, {
        method: "POST",
        csrfToken,
        body: { action, reason },
      });
      setItems((curr) => curr.map((item) => (item.id === id ? updated : item)));
      setRejectId(null);
      setRejectReason("");
      showAlert(
        action === "approve"
          ? "Confirmed! Both parties have now mutually agreed."
          : action === "reject"
            ? "Agreement rejected."
            : "Agreement cancelled.",
        action === "approve" ? "success" : "warning",
      );
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not update agreement.", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleViewPhoto(item: MutualAgreementItem) {
    try {
      const res = await apiRequest<{ name: string; mime: string; data_url: string }>(
        `/agreements/${item.id}/photo/`,
      );
      setPreviewMedia({ name: res.name, mime: res.mime, dataUrl: res.data_url });
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not load verification photo.", "error");
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">DUAL APPROVAL</p>
          <h1>Mutual Agreements</h1>
          <p className="welcome-copy">
            Record physical (cash) or virtual (UPI/bank) transactions — either with another Finubria member or externally verified with photo, name, and PAN.
          </p>
        </div>
      </section>

      <section className="panel form-panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading form-panel-heading">
          <div>
            <h2>Create mutual agreement</h2>
            <p>Choose whether the other person is on Finubria or outside the app.</p>
          </div>
          <div className="agr-party-toggle" role="tablist" aria-label="Agreement party type">
            <button
              type="button"
              role="tab"
              aria-selected={partyMode === "member"}
              className={`agr-party-btn${partyMode === "member" ? " active" : ""}`}
              onClick={() => {
                setPartyMode("member");
                stopCamera();
              }}
            >
              Finubria member
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={partyMode === "external"}
              className={`agr-party-btn${partyMode === "external" ? " active" : ""}`}
              onClick={() => {
                setPartyMode("external");
                setMode("physical");
              }}
            >
              External person
            </button>
          </div>
        </div>

        <form className="entity-form" data-ignore-unsaved="true" onSubmit={(e) => void handleCreate(e)}>
          {partyMode === "member" ? (
            <label className="form-field">
              <span>Other member @username</span>
              <input
                type="text"
                placeholder="e.g. ravi_k"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </label>
          ) : (
            <>
              <label className="form-field">
                <span>Person's full name</span>
                <input
                  type="text"
                  placeholder="Full legal name"
                  value={extName}
                  onChange={(e) => setExtName(e.target.value)}
                  required
                />
              </label>
              <label className="form-field">
                <span>PAN number</span>
                <input
                  type="text"
                  placeholder="ABCDE1234F"
                  maxLength={10}
                  value={extPan}
                  onChange={(e) => setExtPan(e.target.value.toUpperCase())}
                  required
                />
              </label>
              <label className="form-field" style={{ gridColumn: "1 / -1" }}>
                <span>Verification description</span>
                <textarea
                  rows={2}
                  placeholder="Describe the hand-over, witnesses, or proof details."
                  value={extDesc}
                  onChange={(e) => setExtDesc(e.target.value)}
                  required
                />
              </label>
              <div className="form-field" style={{ gridColumn: "1 / -1", display: "grid", gap: 8 }}>
                <span>Verification photo (encrypted in Finubria)</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {!cameraActive ? (
                    <button type="button" className="secondary-button agr-cam-btn" onClick={() => void startCamera("environment")}>
                      📷 Open camera (Back)
                    </button>
                  ) : (
                    <>
                      <button type="button" className="primary-button agr-cam-btn" onClick={capturePhoto}>
                        Capture photo
                      </button>
                      <button type="button" className="secondary-button agr-cam-btn" onClick={toggleCameraFacing}>
                        🔄 {facingMode === "environment" ? "Switch to front" : "Switch to back"}
                      </button>
                      <button type="button" className="secondary-button agr-cam-btn" onClick={stopCamera}>
                        Stop
                      </button>
                    </>
                  )}
                  <label className="secondary-button agr-cam-btn" style={{ cursor: "pointer", display: "inline-flex", alignItems: "center" }}>
                    Upload photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handleFileFallback} />
                  </label>
                </div>
                {cameraActive && (
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    style={{ width: "100%", maxWidth: 360, borderRadius: 12, background: "#000" }}
                  />
                )}
                {extPhoto && (
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <img
                      src={extPhoto}
                      alt="Verification capture"
                      style={{ width: 120, height: 90, objectFit: "cover", borderRadius: 10 }}
                    />
                    <button type="button" className="text-link" onClick={() => setExtPhoto("")}>
                      Remove photo
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <label className="form-field">
            <span>Transaction title</span>
            <input
              type="text"
              placeholder="e.g. Hand loan for shop deposit"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <MoneyField
            id="agreement-amount"
            label="Amount"
            value={amount}
            onValueChange={setAmount}
            placeholder="25,000"
            required
          />
          <label className="form-field">
            <span>Transaction mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as "physical" | "virtual")}>
              <option value="virtual">Virtual (UPI / Bank / Online)</option>
              <option value="physical">Physical (Cash / In-person)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Direction</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value as "initiator_paid" | "counterparty_paid")}>
              <option value="initiator_paid">I paid / lent to them</option>
              <option value="counterparty_paid">They paid / lent to me</option>
            </select>
          </label>
          <label className="form-field">
            <span>Date</span>
            <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} required />
          </label>
          <label className="form-field" style={{ gridColumn: "1 / -1" }}>
            <span>Terms / Notes (optional)</span>
            <textarea
              rows={2}
              placeholder="e.g. Repay by June 2027, cash handed at office."
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
            />
          </label>
          <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
            <button type="submit" className="primary-button" disabled={creating || !title.trim() || !amount}>
              {creating
                ? "Saving…"
                : partyMode === "external"
                  ? "Save verified agreement"
                  : "Send for approval"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" style={{ padding: 16 }}>
        <div className="panel-heading" style={{ marginBottom: 12 }}>
          <div>
            <h2>Your agreements</h2>
            <p>{items.length} record{items.length === 1 ? "" : "s"}</p>
          </div>
        </div>
        {loading ? (
          <p className="approval-meta">Loading agreements…</p>
        ) : items.length === 0 ? (
          <p className="approval-meta">No mutual agreements yet. Create one above to record a verified agreement.</p>
        ) : (
          <div className="agr-list">
            {items.map((item) => (
              <article className="agr-card" key={item.id}>
                <div className="agr-card-top">
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="display-id-pill">{item.display_id}</span>
                      <span className={`status-pill status-${item.status === "mutually_agreed" ? "approved" : item.status === "pending" ? "pending" : "rejected"}`}>
                        {item.status === "mutually_agreed"
                          ? item.is_external
                            ? "✓ Externally verified"
                            : "✓ Mutually agreed"
                          : item.status === "pending"
                            ? "Pending approval"
                            : item.status === "rejected"
                              ? "Rejected"
                              : "Cancelled"}
                      </span>
                      <span className="display-id-pill">
                        {item.agreement_mode === "physical" ? "Cash / Physical" : "Virtual / Online"}
                      </span>
                      {item.is_external && (
                        <span className="display-id-pill">PAN: {item.external_pan_masked}</span>
                      )}
                    </div>
                    <h3 style={{ margin: "8px 0 4px" }}>{item.title}</h3>
                    <p className="approval-meta" style={{ margin: 0 }}>
                      {item.is_external
                        ? `${item.initiator_name} ↔ ${item.external_name} (External) · ${item.transaction_date}`
                        : `${item.initiator_name} (@${item.initiator_username}) ↔ ${item.counterparty_name} (@${item.counterparty_username}) · ${item.transaction_date}`}
                    </p>
                  </div>
                  <strong className="agr-amount">{formatMoney(item.amount)}</strong>
                </div>

                {item.is_external && item.external_description && (
                  <p style={{ margin: "6px 0 0", fontSize: 13 }}>{item.external_description}</p>
                )}
                {item.terms && <p style={{ margin: "6px 0 0", fontSize: 13 }}>{item.terms}</p>}
                {item.rejection_reason && (
                  <p className="inline-alert" style={{ margin: "8px 0 0" }}>
                    Reason: {item.rejection_reason}
                  </p>
                )}

                <div className="agr-approval-row">
                  <span className={item.initiator_approved_at ? "amount-safe" : "approval-meta"}>
                    {item.initiator_approved_at ? "✓" : "○"} {item.initiator_username} approved
                  </span>
                  <span className={item.counterparty_approved_at ? "amount-safe" : "approval-meta"}>
                    {item.counterparty_approved_at ? "✓" : "○"}{" "}
                    {item.is_external ? `${item.external_name} verified` : `${item.counterparty_username} approved`}
                  </span>
                  {item.has_external_photo && (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => void handleViewPhoto(item)}
                    >
                      View verification photo
                    </button>
                  )}
                </div>

                {(item.can_respond || item.can_cancel) && (
                  <div className="agr-actions">
                    {item.can_respond && (
                      <>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={busyId === item.id}
                          onClick={() => void handleRespond(item.id, "approve")}
                        >
                          {busyId === item.id ? "Confirming…" : "Approve & confirm"}
                        </button>
                        {rejectId === item.id ? (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: 1 }}>
                            <input
                              type="text"
                              placeholder="Optional reason for rejecting"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              style={{ flex: 1, minWidth: 160 }}
                            />
                            <button
                              type="button"
                              className="confirm-destructive-button"
                              disabled={busyId === item.id}
                              onClick={() => void handleRespond(item.id, "reject", rejectReason)}
                            >
                              Confirm reject
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => setRejectId(item.id)}
                          >
                            Reject
                          </button>
                        )}
                      </>
                    )}
                    {item.can_cancel && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busyId === item.id}
                        onClick={() => void handleRespond(item.id, "cancel")}
                      >
                        Cancel request
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <MediaPreviewModal media={previewMedia} onClose={() => setPreviewMedia(null)} />
    </>
  );
}
