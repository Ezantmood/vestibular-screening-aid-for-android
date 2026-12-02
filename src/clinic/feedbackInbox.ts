import { getAuth } from 'firebase/auth';
import { doc, getFirestore, setDoc } from 'firebase/firestore/lite';
import type { feedbackContent } from './feedback';

type FeedbackContent = NonNullable<ReturnType<typeof feedbackContent>>;

export async function sendFeedback(
  uid: string,
  ticket: { id: string; createdAtMs: number; content: FeedbackContent },
  appVersion: string,
) {
  const auth = getAuth();
  if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
    throw new Error('A verified account is required.');
  }
  await setDoc(doc(getFirestore(auth.app), 'clinicFeedback', ticket.id), {
    schema: 1,
    submittedBy: uid,
    createdAtMs: ticket.createdAtMs,
    appVersion,
    ...ticket.content,
  });
}
