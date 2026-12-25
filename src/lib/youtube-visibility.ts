import "server-only";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
const settings = () => getFirebaseAdmin().firestore.collection("podPublicSettings").doc("youtube");
export async function readYoutubeVisibility(): Promise<boolean> {
  return (await settings().get()).get("visible") === true;
}
export async function writeYoutubeVisibility(visible: boolean): Promise<void> {
  await settings().set({ visible }, { merge: true });
}
