import React, { useEffect, useState } from "react";
import BackButton from "../components/shared/BackButton";
import { c2bAdminService, type C2bTransaction } from "../services/c2bAdminService";

const C2bReconciliation: React.FC = () => {
  const [transactions, setTransactions] = useState<C2bTransaction[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<C2bTransaction | null>(null);
  const [orderId, setOrderId] = useState("");
  const [amount, setAmount] = useState("");
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadTransactions = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await c2bAdminService.list(status || undefined);
        if (!cancelled) setTransactions(result.data);
      } catch {
        if (!cancelled) setError("Unable to load C2B transactions.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadTransactions();
    return () => {
      cancelled = true;
    };
  }, [status]);

  const reconcile = async () => {
    if (!selected) return;
    setLoading(true);
    setError(null);
    try {
      const updated = await c2bAdminService.reconcile(selected.transaction_id, {
        order_id: Number(orderId),
        amount: Number(amount),
        evidence: evidence.trim(),
        reason: reason.trim(),
      });
      setTransactions((current) => current.map((item) => item.id === updated.id ? updated : item));
      setSelected(null);
      setOrderId("");
      setAmount("");
      setEvidence("");
      setReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reconcile C2B transaction.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-6xl mx-auto p-6 space-y-6">
      <BackButton />
      <h1 className="text-2xl font-semibold">C2B Reconciliation</h1>

      <div className="flex gap-3 items-center">
        <label className="text-sm font-medium" htmlFor="c2b-status">Status</label>
        <select id="c2b-status" value={status} onChange={(event) => setStatus(event.target.value)} className="border rounded px-3 py-2">
          <option value="">All transactions</option>
          <option value="PROCESSED">Successfully allocated</option>
          <option value="UNKNOWN_REFERENCE">Unknown references</option>
          <option value="DUPLICATE">Duplicate IDs</option>
          <option value="AMOUNT_MISMATCH">Incorrect amounts</option>
          <option value="FAILED">Failed / manual review</option>
        </select>
      </div>

      {error && <p className="text-red-600">{error}</p>}
      {loading && <p>Loading C2B transactions...</p>}

      <div className="overflow-x-auto border rounded">
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left p-3">TransID</th>
              <th className="text-left p-3">Status</th>
              <th className="text-left p-3">Reference</th>
              <th className="text-left p-3">Amount</th>
              <th className="text-left p-3">Shortcode</th>
              <th className="text-left p-3">Reason</th>
              <th className="text-left p-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {transactions.map((transaction) => (
              <tr key={transaction.id} className="border-t">
                <td className="p-3 font-mono">{transaction.transaction_id}</td>
                <td className="p-3">{transaction.processing_status}</td>
                <td className="p-3 font-mono">{transaction.bill_reference}</td>
                <td className="p-3">KSh {Number(transaction.transaction_amount).toLocaleString()}</td>
                <td className="p-3">{transaction.business_shortcode}</td>
                <td className="p-3">{transaction.reconciliation_reason ?? "-"}</td>
                <td className="p-3">
                  {transaction.processing_status !== "PROCESSED" && (
                    <button type="button" className="border px-3 py-1 rounded" onClick={() => setSelected(transaction)}>Review</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <section className="border p-4 space-y-3">
          <h2 className="font-semibold">Manual reconciliation: {selected.transaction_id}</h2>
          <label className="block text-sm">Order ID<input className="mt-1 block border rounded px-3 py-2 w-full" type="number" value={orderId} onChange={(event) => setOrderId(event.target.value)} /></label>
          <label className="block text-sm">Verified amount<input className="mt-1 block border rounded px-3 py-2 w-full" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label className="block text-sm">Supporting transaction evidence<textarea className="mt-1 block border rounded px-3 py-2 w-full" value={evidence} onChange={(event) => setEvidence(event.target.value)} /></label>
          <label className="block text-sm">Reconciliation reason<textarea className="mt-1 block border rounded px-3 py-2 w-full" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <div className="flex gap-3">
            <button type="button" className="bg-green-700 text-white px-4 py-2 rounded" onClick={() => void reconcile()} disabled={loading}>Allocate verified payment</button>
            <button type="button" className="border px-4 py-2 rounded" onClick={() => setSelected(null)}>Cancel</button>
          </div>
        </section>
      )}
    </main>
  );
};

export default C2bReconciliation;
