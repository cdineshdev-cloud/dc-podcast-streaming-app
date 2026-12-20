import type { Catalog } from "@/types/podcast";

export const demoCatalog: Catalog = {
  categories: [
    { id: "cybersecurity", name: "Cybersecurity", description: "Understand systems, networks and defence.", order: 1, status: "published" },
    { id: "finance", name: "Finance", description: "Build money clarity and business judgement.", order: 2, status: "published" },
    { id: "thinking", name: "Thinking", description: "Stronger attention, decisions and mental models.", order: 3, status: "published" },
  ],
  podcasts: [
    { id: "cyber-mastery", categoryId: "cybersecurity", title: "Cyber Mastery", description: "From packet basics to practical blue and red team thinking.", accent: "linear-gradient(135deg,#22c55e,#064e3b)", playlistCount: 2, episodeCount: 3, order: 1, status: "published" },
    { id: "money-mastery", categoryId: "finance", title: "Money Mastery", description: "Simple Tanglish lessons for financial independence.", accent: "linear-gradient(135deg,#fbbf24,#92400e)", playlistCount: 2, episodeCount: 2, order: 2, status: "published" },
    { id: "brain-studio", categoryId: "thinking", title: "Brain Studio", description: "Attention, memory and thoughtful living without hype.", accent: "linear-gradient(135deg,#a78bfa,#4c1d95)", playlistCount: 1, episodeCount: 1, order: 3, status: "published" },
  ],
  playlists: [
    { id: "network-foundations", podcastId: "cyber-mastery", title: "Networking Fundamentals", description: "See how packets actually move.", accent: "linear-gradient(135deg,#34d399,#0f172a)", episodeCount: 2, order: 1, status: "published" },
    { id: "ethical-hacking", podcastId: "cyber-mastery", title: "Ethical Hacking", description: "Authorized testing from attacker and defender views.", accent: "linear-gradient(135deg,#06b6d4,#164e63)", episodeCount: 1, order: 2, status: "published" },
    { id: "money-basics", podcastId: "money-mastery", title: "Money Basics", description: "Income, expenses, cash flow and safety nets.", accent: "linear-gradient(135deg,#facc15,#713f12)", episodeCount: 1, order: 1, status: "published" },
    { id: "billionaire-habits", podcastId: "money-mastery", title: "Billionaire Habits", description: "Long-term thinking without shortcuts.", accent: "linear-gradient(135deg,#fb7185,#881337)", episodeCount: 1, order: 2, status: "published" },
    { id: "attention-mastery", podcastId: "brain-studio", title: "Attention Mastery", description: "Learn when the mind wanders and how to return.", accent: "linear-gradient(135deg,#c084fc,#312e81)", episodeCount: 1, order: 1, status: "published" },
  ],
  episodes: [
    { id: "packet-journey", podcastId: "cyber-mastery", playlistId: "network-foundations", title: "A Packet's Journey", description: "ARP, IP, routing and TCP explained as one connected story.", audioUrl: "https://res.cloudinary.com/demo/video/upload/dog.mp3", duration: 58, episodeNumber: 1, order: 1, publishedAt: "2026-12-20T00:00:00.000Z", status: "published" },
    { id: "tcp-handshake", podcastId: "cyber-mastery", playlistId: "network-foundations", title: "Why TCP Needs a Handshake", description: "Reliability, sequence numbers and what defenders observe.", audioUrl: "https://res.cloudinary.com/demo/video/upload/dog.mp3", duration: 58, episodeNumber: 2, order: 2, publishedAt: "2026-12-19T00:00:00.000Z", status: "published" },
    { id: "trust-boundaries", podcastId: "cyber-mastery", playlistId: "ethical-hacking", title: "Think in Trust Boundaries", description: "A safe method to map attack surface and controls.", audioUrl: "https://res.cloudinary.com/demo/video/upload/dog.mp3", duration: 58, episodeNumber: 1, order: 1, publishedAt: "2026-12-18T00:00:00.000Z", status: "published" },
    { id: "first-budget", podcastId: "money-mastery", playlistId: "money-basics", title: "Your First ₹ Budget", description: "A beginner-friendly system for needs, savings and goals.", audioUrl: "https://res.cloudinary.com/demo/video/upload/dog.mp3", duration: 58, episodeNumber: 1, order: 1, publishedAt: "2026-12-17T00:00:00.000Z", status: "published" },
    { id: "long-term-decisions", podcastId: "money-mastery", playlistId: "billionaire-habits", title: "Long-Term Decisions", description: "How compounding changes daily choices.", audioUrl: "https://res.cloudinary.com/demo/video/upload/dog.mp3", duration: 58, episodeNumber: 1, order: 1, publishedAt: "2026-12-16T00:00:00.000Z", status: "published" },
    { id: "dmn-cen", podcastId: "brain-studio", playlistId: "attention-mastery", title: "DMN and CEN Without Confusion", description: "Mind wandering and focused control in plain language.", audioUrl: "https://res.cloudinary.com/demo/video/upload/dog.mp3", duration: 58, episodeNumber: 1, order: 1, publishedAt: "2026-12-15T00:00:00.000Z", status: "published" },
  ],
};
