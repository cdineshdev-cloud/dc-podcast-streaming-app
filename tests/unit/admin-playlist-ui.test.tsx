// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/admin-dashboard";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("keeps dates on playlists and lets the admin move an episode within its playlist", async () => {
  const p = { id: "p1", title: "Morning", description: "Morning", status: "published", order: 1, podcastId: "podcast-library" };
  const other = { ...p, id: "p2", title: "Evening" };
  const songs = [
    { id: "a", title: "First song", description: "One", playlistId: "p1", order: 1, status: "draft" },
    { id: "b", title: "Second song", description: "Two", playlistId: "p1", order: 2, status: "published" },
    { id: "c", title: "Other song", description: "Three", playlistId: "p2", order: 1, status: "published" },
  ];
  const mockFetch = vi.fn(async (_: string, options?: RequestInit) => {
    if (options?.method === "PATCH") {
      songs[0].order = 2; songs[1].order = 1;
      return Response.json({ ok: true });
    }
    return Response.json({ category: [], podcast: [], playlist: [p, other], episode: songs });
  });
  vi.stubGlobal("fetch", mockFetch);
  render(createElement(AdminDashboard, { email: "test@example.invalid" }));
  expect(screen.getByLabelText("Playlist date")).toBeVisible();
  expect(screen.queryByText(/^category$/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Episodes" }));
  expect(screen.getByLabelText("Audio storage")).toHaveValue("b2");
  expect(screen.getByRole("option", { name: "Backblaze B2 (recommended)" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Cloudinary" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Playlist date")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Publish date")).not.toBeInTheDocument();
  const up = await screen.findByRole("button", { name: "Move Second song up" });
  expect(screen.queryByText("Other song")).not.toBeInTheDocument();
  fireEvent.click(up);
  await waitFor(() => expect(screen.getByRole("button", { name: "Move Second song up" })).toBeDisabled());
  const patch = mockFetch.mock.calls.find(([, options]) => options?.method === "PATCH")?.[1];
  expect(JSON.parse(String(patch?.body))).toEqual({ playlistId: "p1", episodeId: "b", direction: "up" });
});


it("shows a failed catalog load and recovers instead of silently displaying an empty list", async () => {
  const mockFetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ category: [], podcast: [], playlist: [], episode: [] }));
  vi.stubGlobal("fetch", mockFetch);
  render(createElement(AdminDashboard, { email: "test@example.invalid" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load content.");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No playlists yet.")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it("focuses the edit title, saves metadata without uploading audio, and keeps errors in the editor", async () => {
  const playlist = { id: "p1", title: "Morning", description: "Morning", status: "published", order: 1, podcastId: "podcast-library" };
  const episode = { id: "e1", title: "தமிழ் episode", description: "Details", playlistId: "p1", status: "draft", order: 1, audioUrl: "/api/audio/e1?v=old", b2AudioKey: "pod/audio/old.m4a", format: "m4a" };
  const data = { category: [], podcast: [], playlist: [playlist], episode: [episode] };
  let saves = 0;
  const mockFetch = vi.fn(async (_: string, options?: RequestInit) => {
    if (options?.method === "POST" && ++saves === 1) return Response.json({ error: "Could not save." }, { status: 503 });
    if (options?.method === "POST") return Response.json({ ok: true, id: episode.id });
    return Response.json(data);
  });
  vi.stubGlobal("fetch", mockFetch);
  const scrollIntoView = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
  try {
    render(createElement(AdminDashboard, { email: "test@example.invalid" }));
    await screen.findByRole("button", { name: "Edit Morning" });
    fireEvent.click(screen.getByRole("button", { name: "Episodes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit தமிழ் episode" }));
    expect(screen.getByLabelText("Title")).toHaveFocus();
    expect(screen.getByLabelText("Audio storage")).toHaveValue("b2");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Edited தமிழ்" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
    expect(screen.getByLabelText("Title")).toHaveValue("Edited தமிழ்");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh library" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
    expect(screen.getByLabelText("Title")).toHaveValue("Edited தமிழ்");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Changes saved.")).toBeVisible();
    expect(mockFetch.mock.calls.some(([url]) => url.includes("upload"))).toBe(false);
    const lastSave = mockFetch.mock.calls.filter(([, options]) => options?.method === "POST").at(-1)?.[1];
    expect(JSON.parse(String(lastSave?.body)).data).toMatchObject({ title: "Edited தமிழ்", b2AudioKey: "pod/audio/old.m4a", audioUrl: "/api/audio/e1?v=old" });
  } finally { Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"); }
});

it("requires an explicit accessible deletion confirmation and keeps cancellation non-destructive", async () => {
  const first = { id: "p1", title: "Synthetic first", description: "Test", status: "draft", order: 1, podcastId: "podcast-library" };
  const second = { ...first, id: "p2", title: "Synthetic second" };
  const playlists = [first, second];
  const mockFetch = vi.fn(async (_: string, options?: RequestInit) => {
    if (options?.method === "POST") {
      const payload = JSON.parse(String(options.body));
      expect(payload).toEqual({ action: "delete", entity: "playlist", id: "p2" });
      playlists.splice(1, 1);
      return Response.json({ ok: true, id: "p2" });
    }
    return Response.json({ category: [], podcast: [], playlist: playlists, episode: [] });
  });
  vi.stubGlobal("fetch", mockFetch);
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  // JSDOM doesn't implement dialog lifecycle in every supported version.
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
  try {
    render(createElement(AdminDashboard, { email: "test@example.invalid" }));
    const removeFirst = await screen.findByRole("button", { name: "Delete Synthetic first" });
    fireEvent.click(removeFirst);
    expect(screen.getByRole("dialog", { name: "Delete playlist?" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(mockFetch.mock.calls.some(([, request]) => request?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(removeFirst).toHaveFocus();
    expect(mockFetch.mock.calls.some(([, request]) => request?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete Synthetic second" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Deleted.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Delete Synthetic second" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Synthetic first" })).toBeVisible();
    expect(mockFetch.mock.calls.filter(([, request]) => request?.method === "POST")).toHaveLength(1);
  } finally {
    if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show); else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (close) Object.defineProperty(HTMLDialogElement.prototype, "close", close); else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  }
});
