"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { getFirebaseClient, isFirebaseConfigured } from "@/lib/firebase/client";
import type { Catalog } from "@/types/podcast";

const EMPTY_CATALOG: Catalog = { categories: [], podcasts: [], playlists: [], episodes: [] };
const sections = ["categories", "podcasts", "playlists", "episodes"] as const;

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog>(EMPTY_CATALOG);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [error, setError] = useState(isFirebaseConfigured ? "" : "The playlist catalog is not configured.");

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const timeout = window.setTimeout(() => {
      setError("Couldn't connect to playlists. Check your connection.");
      setLoading(false);
    }, 12000);
    const disposers: (() => void)[] = [];
    try {
      const { firestore } = getFirebaseClient();
      for (const name of sections) {
        // Keep the published filter for Firestore rules; sort locally to avoid a composite index.
        const visible = query(collection(firestore, name), where("status", "==", "published"));
        disposers.push(onSnapshot(visible, { includeMetadataChanges: true }, (snapshot) => {
          const items = snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
            .sort((a, b) => {
              const first = Number((a as { order?: number }).order) || 0;
              const second = Number((b as { order?: number }).order) || 0;
              return first - second || a.id.localeCompare(b.id);
            }) as Catalog[typeof name];
          setCatalog((previous) => ({ ...previous, [name]: items }));
          if (name === "playlists" && (!snapshot.metadata.fromCache || items.length)) {
            window.clearTimeout(timeout);
            setError("");
            setLoading(false);
          }
        }, (failure) => {
          console.warn("Catalog could not load", name, failure.code);
          if (name === "playlists") {
            window.clearTimeout(timeout);
            setError("Couldn't load published playlists. Try refreshing.");
            setLoading(false);
          }
        }));
      }
    } catch {
      window.clearTimeout(timeout);
      disposers.forEach((dispose) => dispose());
      queueMicrotask(() => {
        setError("The playlist catalog is not configured correctly.");
        setLoading(false);
      });
    }
    return () => {
      window.clearTimeout(timeout);
      disposers.forEach((dispose) => dispose());
    };
  }, []);

  return { catalog, loading, error };
}
