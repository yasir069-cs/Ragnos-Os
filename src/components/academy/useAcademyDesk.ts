import { useEffect, useRef, useState } from 'react';
import {
  academyStateForRole, applyAcademyCommand, createAcademyDesk, migrateAcademyDesk, type AcademyCommand, type AcademyDeskState,
} from '../../lib/academyDesk';
import { resolveLiveReceiptSnapshot } from '../../lib/branding';
import { academyDeskService, standaloneDemoBuild } from '../../lib/services/ragnosService';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';

const demoStorage = 'ragnos_academy_desk_v1';

function readDemoAcademy(): AcademyDeskState {
  const saved = localStorage.getItem(demoStorage);
  return saved ? migrateAcademyDesk(JSON.parse(saved) as AcademyDeskState) : createAcademyDesk();
}

export function useAcademyDesk() {
  const auth = useRagnosStore((state) => state.auth);
  const settings = useRagnosStore((state) => state.settings);
  const oracleMode = useRagnosStore((state) => state.oracleMode);
  const { permitted } = usePermittedPaymentMethods();
  const demo = standaloneDemoBuild || (import.meta.env.DEV && oracleMode === 'local-store-fallback');
  const [data, setData] = useState<AcademyDeskState>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const requestVersion = useRef(0);

  useEffect(() => {
    let current = true;
    const version = ++requestVersion.current;
    setLoading(true);
    setLoadError('');
    async function load() {
      try {
        const result = demo ? academyStateForRole(readDemoAcademy(), auth.role) : (await academyDeskService.load()).data;
        if (!current || version !== requestVersion.current) return;
        if (!result) throw new Error('Academy records are temporarily unavailable.');
        setData(result);
      } catch (error) {
        if (!current || version !== requestVersion.current) return;
        setData(undefined);
        setLoadError(error instanceof Error ? error.message : 'Academy records could not be loaded.');
      } finally {
        if (current && version === requestVersion.current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [auth.role, auth.userId, demo, reloadKey]);

  async function save(command: AcademyCommand) {
    if (inFlight.current) throw new Error('Wait for the current Academy update.');
    inFlight.current = true;
    setBusy(true);
    ++requestVersion.current;
    try {
      if (demo) {
        const write = () => {
          const result = applyAcademyCommand(readDemoAcademy(), command, {
            now: new Date().toISOString(), actor: { id: auth.userId, name: auth.displayNameEn, role: auth.role },
            methods: permitted, snapshot: resolveLiveReceiptSnapshot(undefined, settings),
            taxRatePercent: settings.taxRatePercent, maxDiscountPercent: settings.maxDiscountPercent,
          });
          localStorage.setItem(demoStorage, JSON.stringify(result.state));
          return result;
        };
        try {
          const result = navigator.locks ? await navigator.locks.request(demoStorage, write) : write();
          setData(academyStateForRole(result.state, auth.role));
          return result;
        } catch (error) {
          setData(academyStateForRole(readDemoAcademy(), auth.role));
          throw error;
        }
      }

      const response = await academyDeskService.save(command);
      if (!response.ok || !response.data) {
        if (response.status === 409) {
          const fresh = await academyDeskService.load();
          if (fresh.data) setData(fresh.data);
        }
        throw new Error(response.message || 'The Academy change could not be saved.');
      }
      setData(response.data.state);
      return response.data;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { data, loading, loadError, busy, save, refresh: () => setReloadKey((key) => key + 1) };
}
