"use client";

import { useEffect, useState } from "react";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { demoCatalog } from "@/lib/demo-data";
import { getFirebaseClient, isFirebaseConfigured } from "@/lib/firebase/client";
import type { Catalog } from "@/types/podcast";

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog>(demoCatalog);
  const [source, setSource] = useState<"demo" | "firestore">("demo");
  const [loading, setLoading] = useState(isFirebaseConfigured);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    async function load() {
      try {
        const firestore = getFirebaseClient().firestore;
        const names = ["categories", "podcasts", "playlists", "episodes"] as const;
        const snapshots = await Promise.all(names.map((name) => getDocs(query(collection(firestore, name), where("status", "==", "published"), orderBy("order", "asc")))));
        if (!active) return;
        const next = Object.fromEntries(snapshots.map((snapshot, index) => [names[index], snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))])) as unknown as Catalog;
        if (next.podcasts.length) {
          setCatalog(next);
          setSource("firestore");
        }
      } catch (error) {
        console.error("Catalog fallback active", error);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  return { catalog, source, loading };
}
