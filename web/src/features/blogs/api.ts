import { apiRequest } from "../../shared/api";

export type BlogSummary = {
  id: string;
  slug: string;
  title: string;
  category: string;
  impact_level: "high" | "medium" | "info" | string;
  teaser: string;
  source_name: string;
  effective_date: string | null;
  published_at: string;
  is_pro_only: boolean;
  is_locked: boolean;
  wallet_impact_count: number;
  action_tips_count: number;
};

export type BlogDetail = BlogSummary & {
  body: string;
  wallet_impact: string[];
  action_tips: string[];
};

export type BlogListResponse = {
  has_pro_access: boolean;
  is_admin: boolean;
  categories: string[];
  results: BlogSummary[];
};

export type BlogCreateInput = {
  title: string;
  category: string;
  impact_level: "high" | "medium" | "info";
  teaser: string;
  body: string;
  wallet_impact: string[];
  action_tips: string[];
  source_name?: string;
  effective_date?: string | null;
  is_pro_only?: boolean;
};

export function listBlogs(category = "", signal?: AbortSignal) {
  const qs = category && category !== "All" ? `?category=${encodeURIComponent(category)}` : "";
  return apiRequest<BlogListResponse>(`/blogs/${qs}`, { signal });
}

export function getBlogDetail(slug: string, signal?: AbortSignal) {
  return apiRequest<BlogDetail>(`/blogs/${encodeURIComponent(slug)}/`, { signal });
}

export function publishBlog(input: BlogCreateInput, csrfToken: string) {
  return apiRequest<BlogDetail>("/blogs/", {
    method: "POST",
    body: input,
    csrfToken,
  });
}
