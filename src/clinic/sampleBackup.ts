import { getAuth } from 'firebase/auth';
import { doc, getDoc, getFirestore, setDoc } from 'firebase/firestore/lite';

// The remote document can only contain this fixture. No patient data is accepted here.
export const SAMPLE_BACKUP = Object.freeze({ schema: 1, pursuit: 92, saccade: 185 });

function sampleDocument(uid: string) {
  const auth = getAuth();
  if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
    throw new Error('A verified account is required.');
  }
  return doc(getFirestore(auth.app), 'clinicSampleBackups', uid);
}

export async function backUpSample(uid: string): Promise<void> {
  await setDoc(sampleDocument(uid), SAMPLE_BACKUP);
}

export async function restoreSample(uid: string): Promise<typeof SAMPLE_BACKUP | null> {
  const snapshot = await getDoc(sampleDocument(uid));
  if (!snapshot.exists()) return null;
  const value = snapshot.data();
  if (
    Object.keys(value).length !== 3 ||
    value.schema !== SAMPLE_BACKUP.schema ||
    value.pursuit !== SAMPLE_BACKUP.pursuit ||
    value.saccade !== SAMPLE_BACKUP.saccade
  ) {
    throw new Error('The sample backup is invalid.');
  }
  return SAMPLE_BACKUP;
}
