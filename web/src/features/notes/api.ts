import { apiRequest } from "../../shared/api";

export type NoteColor = "default" | "amber" | "mint" | "sky" | "lavender" | "rose";

export type NoteItem = {
  id: string;
  title: string;
  body: string;
  color: NoteColor;
  is_pinned: boolean;
  char_count: number;
  word_count: number;
  created_at: string;
  updated_at: string;
};

export type NoteUsage = {
  used: number;
  max_notes: number; // 0 = unlimited
  is_unlimited: boolean;
  can_create: boolean;
  remaining: number | null;
  plan_name: string;
  plan_slug: string;
};

export type NotesListResponse = {
  results: NoteItem[];
  usage: NoteUsage;
};

export type NoteMutationResponse = {
  note: NoteItem;
  usage: NoteUsage;
};

export type NoteDeleteResponse = {
  deleted: boolean;
  id: string;
  usage: NoteUsage;
};

export function fetchNotes(query = "", signal?: AbortSignal) {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
  return apiRequest<NotesListResponse>(`/notes/${qs}`, { signal });
}

export function createNote(
  payload: { title: string; body: string; color?: NoteColor; is_pinned?: boolean },
  csrfToken: string,
) {
  return apiRequest<NoteMutationResponse>("/notes/", {
    method: "POST",
    body: payload,
    csrfToken,
  });
}

export function updateNote(
  id: string,
  payload: Partial<{ title: string; body: string; color: NoteColor; is_pinned: boolean }>,
  csrfToken: string,
) {
  return apiRequest<NoteMutationResponse>(`/notes/${id}/`, {
    method: "PATCH",
    body: payload,
    csrfToken,
  });
}

export function deleteNote(id: string, csrfToken: string) {
  return apiRequest<NoteDeleteResponse>(`/notes/${id}/`, {
    method: "DELETE",
    csrfToken,
  });
}
