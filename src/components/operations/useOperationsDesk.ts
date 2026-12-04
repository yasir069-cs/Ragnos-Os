import { useEffect, useRef, useState } from 'react';
import { resolveLiveReceiptSnapshot } from '../../lib/branding';
import {
  createOperationsDesk, memberPtCatalogue, migrateOperationsDesk, operationsStateForRole, updateOperationsDesk,
  type DeskCustomerFields, type OperationsCommand, type OperationsDesk, type OperationsDeskId,
} from '../../lib/operationsDesk';
import { operationsDeskService, standaloneDemoBuild } from '../../lib/services/ragnosService';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';

export function useOperationsDesk(key: OperationsDeskId) {
  const auth = useRagnosStore((state) => state.auth);
  const settings = useRagnosStore((state) => state.settings);
  const oracleMode = useRagnosStore((state) => state.oracleMode);
  const { permitted } = usePermittedPaymentMethods();
  const demo = standaloneDemoBuild || (import.meta.env.DEV && oracleMode === 'local-store-fallback');
  const storageKey = `ragnos_operations_${key}_v1`;
  const [state, setState] = useState<OperationsDesk>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  function readLocal() {
    const value = localStorage.getItem(storageKey);
    if (value) return migrateOperationsDesk(key, JSON.parse(value) as OperationsDesk);
    if (key !== 'member-pt') return createOperationsDesk(key, true);
    const legacy = localStorage.getItem('ragnos_operations_pt_v1');
    const catalogue = memberPtCatalogue(legacy ? JSON.parse(legacy) as OperationsDesk : undefined);
    localStorage.setItem(storageKey, JSON.stringify(catalogue));
    return catalogue;
  }

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    async function load() {
      try {
        const response = demo ? { data: operationsStateForRole(readLocal(), auth.role, key), message: undefined }
          : await operationsDeskService.load(key);
        if (!current) return;
        if (!response.data) throw new Error(response.message || 'The separate Operations service is unavailable.');
        setState(response.data);
      } catch (error) {
        if (current) {
          setState(undefined);
          setError(error instanceof Error ? error.message : 'Unable to load records.');
        }
      } finally {
        if (current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [key, reload, demo, auth.userId, auth.role]);

  async function save(command: OperationsCommand, legacy?: DeskCustomerFields) {
    if (inFlight.current) throw new Error('Wait for the current update.');
    inFlight.current = true;
    setBusy(true);
    try {
      if (demo) {
        const update = () => {
          const result = updateOperationsDesk(key, readLocal(), command, {
            actor: { id: auth.userId, role: auth.role, name: auth.displayNameEn }, now: new Date().toISOString(),
            methods: permitted, snapshot: resolveLiveReceiptSnapshot(undefined, settings),
            taxRatePercent: 0, maxDiscountPercent: 0, legacy,
          });
          localStorage.setItem(storageKey, JSON.stringify(result.state));
          return result;
        };
        const result = navigator.locks ? await navigator.locks.request(storageKey, update) : update();
        setState(operationsStateForRole(result.state, auth.role, key));
        return result;
      }
      const response = await operationsDeskService.save(key, command);
      if (!response.ok || !response.data) {
        if (response.status === 409) {
          const fresh = await operationsDeskService.load(key);
          if (fresh.data) setState(fresh.data);
        }
        throw new Error(response.message || 'Unable to save these records.');
      }
      setState(response.data.state);
      return response.data;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { state, save, loading, error, busy, refresh: () => setReload((value) => value + 1) };
}

export type OperationsController = ReturnType<typeof useOperationsDesk>;
