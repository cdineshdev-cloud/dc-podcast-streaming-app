type SignInFeedback = {
  kind: "notice" | "error";
  message: string;
};

export function getAdminSignInFeedback(reason: unknown, responseStatus?: number): SignInFeedback {
  if (responseStatus === 403) {
    return { kind: "error", message: "This account doesn't have admin access. Try an approved Google account." };
  }
  if (responseStatus === 503 || (responseStatus !== undefined && responseStatus >= 500)) {
    return { kind: "error", message: "Admin sign-in is temporarily unavailable. Please try again later." };
  }
  if (responseStatus === 401) {
    return { kind: "error", message: "Couldn't verify your Google sign-in. Please sign in again." };
  }
  const code = typeof reason === "object" && reason !== null && "code" in reason ? reason.code : undefined;
  switch (code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/user-cancelled":
      return { kind: "notice", message: "Sign-in cancelled. You can try again." };
    case "auth/popup-blocked":
      return { kind: "error", message: "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again." };
    case "auth/unauthorized-domain":
      return { kind: "error", message: "Google sign-in isn't enabled for this site. Contact the podcast site administrator." };
    case "auth/network-request-failed":
      return { kind: "error", message: "Couldn't connect to Google. Check your internet connection and try again." };
    default:
      return { kind: "error", message: "Couldn't sign in. Please try again." };
  }
}
