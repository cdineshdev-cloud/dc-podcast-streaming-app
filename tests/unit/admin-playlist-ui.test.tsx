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

