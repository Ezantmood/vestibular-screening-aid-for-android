import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { Stage } from './Stage';
import { simulateTrial, type Scenario, type SimulationResult } from '../src/clinic/simulation';
import { metricLabel, metricText } from '../src/clinic/reportValues';
function Pursuit() {
  const [run, setRun] = useState(false);
  const [scenario, setScenario] = useState<Scenario>('complete');
  const [result, setResult] = useState<SimulationResult>();
  if (run)
    return (
      <Stage
        test="smooth-pursuit"
        scenario={scenario}
        lang="en"
        cancel={() => setRun(false)}
        finish={() => {
          setResult(simulateTrial('smooth-pursuit', scenario));
          setRun(false);
        }}
      />
    );
  return (
    <main className="first">
      <strong>Simulation</strong>
      <h1>Smooth pursuit</h1>
      <p>Follow the yellow dot for 10 seconds.</p>
      <label>
        Sample signal{' '}
        <select value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)}>
          <option value="complete">Complete</option>
          <option value="gap">Signal gap</option>
          <option value="lost">No signal</option>
        </select>
      </label>
      <button
        data-testid="start"
        onClick={() => {
          setResult(undefined);
          setRun(true);
        }}
      >
        Start
      </button>
      {result && (
        <section data-quality={result.quality}>
          <h2>Simulated result</h2>
          {result.rows.length ? (
            result.rows.map((row) => (
              <p key={row.id}>
                {metricLabel('en', row)} <b data-metric={row.id}>{metricText('en', row)}</b>
              </p>
            ))
          ) : (
            <p>No signal. Retry this test.</p>
          )}
        </section>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Pursuit />);
