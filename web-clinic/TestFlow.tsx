import type { Patient, ClinicTestId } from '../src/clinic/types';
import { useClinic } from './context';
import { tr, GoBack } from '../web/ui';
export type FlowProps = {
  plan: ClinicTestId[];
  patient: Patient | null;
  cancel: () => void;
  done: () => void;
};
export function TestFlow({ cancel }: FlowProps) {
  const { lang } = useClinic();
  return (
    <main className="wrap workspace">
      <GoBack lang={lang} onClick={cancel} />
      <p>
        {tr(lang)(
          'Camera checks are required before recording.',
          'Cần kiểm tra camera trước khi ghi.',
        )}
      </p>
    </main>
  );
}
