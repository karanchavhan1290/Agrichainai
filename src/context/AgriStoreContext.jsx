import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';
import { CROP_APMC_PRICE_SERIES } from '../config/crops.js';

const AgriStoreContext = createContext(null);

export const APMC_PRICE_SERIES = CROP_APMC_PRICE_SERIES;

export const STATUS_LABELS = {
  PENDING_APPROVAL: 'Pending Approval',
  GRADED: 'Officially Graded',
  IN_STORAGE: 'In Cold Storage',
  DISPATCHED: 'Dispatched',
};

export function getStatusLabel(status) {
  return STATUS_LABELS[status] || status;
}

export function AgriStoreProvider({ children }) {
  const { user } = useAuth();
  const [batches, setBatches] = useState([]);
  const [chambers, setChambers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadedUserKey, setLoadedUserKey] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);
  const currentUserKey = user ? `${user.id}:${user.role}` : null;
  const effectiveLoading = loading || Boolean(currentUserKey && loadedUserKey !== currentUserKey);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage((c) => (c === msg ? null : c));
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const refreshData = useCallback(async () => {
    if (!user) {
      setBatches([]);
      setChambers([]);
      setToastMessage(null);
      setLoadedUserKey(null);
      setLoading(false);
      return;
    }

    const activeKey = `${user.id}:${user.role}`;
    setLoading(true);
    try {
      if (user.role === 'farmer') {
        const fetchedBatches = await api.getBatches();
        setBatches(fetchedBatches);
        setChambers([]);
      } else {
        const [fetchedBatches, fetchedChambers] = await Promise.all([
          api.getBatches(),
          api.getChambers()
        ]);
        setBatches(fetchedBatches);
        setChambers(fetchedChambers);
      }
      setLoadedUserKey(activeKey);
    } catch (err) {
      console.error('Failed to sync data from backend:', err);
      setLoadedUserKey(activeKey);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Farmer creates new batch
  const requestStorage = async (batchData) => {
    try {
      const created = await api.createBatch(batchData);
      setBatches(prev => [created, ...prev]);
      showToast(`Batch ${created.id} submitted for APMC review!`);
      return created;
    } catch (err) {
      showToast(`Booking failed: ${err.message}`);
      throw err;
    }
  };

  // Manager approves and grades batch
  const approveAndStoreBatch = async (batchId, gradingData) => {
    try {
      const updated = await api.approveBatch(batchId, gradingData);
      setBatches(prev => prev.map(b => b.id === batchId ? updated : b));
      showToast(`Batch ${batchId} officially certified as ${updated.grade}!`);
      return updated;
    } catch (err) {
      showToast(`Grading failed: ${err.message}`);
      throw err;
    }
  };

  // Manager assigns cold chamber
  const assignChamber = async (batchId, chamberId) => {
    try {
      const res = await api.assignChamber(batchId, { chamberId });
      const updatedBatch = res.batch || res;
      setBatches(prev => prev.map(b => b.id === batchId ? updatedBatch : b));
      if (Array.isArray(res.chambers)) {
        setChambers(res.chambers);
      }
      showToast(`Batch ${batchId} assigned to ${chamberId}!`);
      return updatedBatch;
    } catch (err) {
      showToast(`Chamber assignment failed: ${err.message}`);
      throw err;
    }
  };

  // Manager dispatches batch
  const dispatchBatch = async (batchId, dispatchData) => {
    try {
      const res = await api.dispatchBatch(batchId, dispatchData);
      const updatedBatch = res.batch || res;
      setBatches(prev => prev.map(b => b.id === batchId ? updatedBatch : b));
      if (Array.isArray(res.chambers)) {
        setChambers(res.chambers);
      }
      const gatePass = updatedBatch.dispatchDetails?.dispatchId;
      const vehicleNo = updatedBatch.dispatchDetails?.vehicleNumber || updatedBatch.vehicleNumber;
      const releasedTons = updatedBatch.dispatchDetails?.releasedTons;
      const chamberLabel = updatedBatch.dispatchDetails?.releasedFromChamber || updatedBatch.chamber;
      const toastMsg = gatePass
        ? `Dispatch Authorized · Gate Pass ${gatePass}${vehicleNo ? ` · ${vehicleNo}` : ''} · ${releasedTons ?? (updatedBatch.quantityQuintals / 10).toFixed(2)} T released from ${chamberLabel}`
        : `Batch ${batchId} dispatched to ${dispatchData.destinationMandi}!`;
      showToast(toastMsg);
      return {
        batch: updatedBatch,
        chambers: res.chambers,
        message: res.message || toastMsg,
      };
    } catch (err) {
      showToast(`Dispatch failed: ${err.message}`);
      throw err;
    }
  };

  // Manager confirms delivery at destination APMC
  const confirmDelivery = async (batchId) => {
    try {
      const res = await api.confirmBatchDelivery(batchId);
      const updatedBatch = res.batch || res;
      setBatches(prev => prev.map(b => b.id === batchId ? updatedBatch : b));
      const gatePass = updatedBatch.dispatchDetails?.dispatchId || batchId;
      showToast(`Confirmed Delivered · Gate Pass ${gatePass}`);
      return updatedBatch;
    } catch (err) {
      showToast(`Delivery confirmation failed: ${err.message}`);
      throw err;
    }
  };

  return (
    <AgriStoreContext.Provider
      value={{
        batches,
        chambers,
        loading: effectiveLoading,
        toastMessage,
        showToast,
        refreshData,
        requestStorage,
        approveAndStoreBatch,
        assignChamber,
        dispatchBatch,
        confirmDelivery
      }}
    >
      {children}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#101B16] text-white px-5 py-3 !rounded-[8px] border border-emerald-500/25 flex items-center gap-3 font-medium text-sm">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
          {toastMessage}
        </div>
      )}
    </AgriStoreContext.Provider>
  );
}

export function useAgriStore() {
  const context = useContext(AgriStoreContext);
  if (!context) {
    throw new Error('useAgriStore must be used within an AgriStoreProvider');
  }
  return context;
}
