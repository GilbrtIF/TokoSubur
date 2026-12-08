import { useEffect, useRef, useState } from 'react';
import {
  previewSalesFile,
  saveSalesImport,
} from '../services/salesImportService';
import { validateSalesImportFile } from '../utils/salesImportUtils';
import { getChannels } from '../services/transactionService';

export default function useSalesImport({ onSave }) {
  const inputRef = useRef(null);

  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [channels, setChannels] = useState([]);
  const [kanal, setKanal] = useState('');
  const [month, setMonth] = useState('');

  useEffect(() => {
    let active = true;
    getChannels().then((data) => { if (active) setChannels(data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);

  const chooseFile = (selectedFile) => {
    if (!selectedFile) return;

    const validationMessage = validateSalesImportFile(selectedFile);
    if (validationMessage) {
      setError(validationMessage);
      return;
    }

    setError('');
    setFile(selectedFile);
    setPreview(null);
  };

  const removeFile = () => {
    setFile(null);
    setPreview(null);
    setError('');
    setStep(1);

    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const goPreview = async () => {
    if (!file || loading) return;

    setLoading(true);
    setError('');

    try {
      const result = await previewSalesFile(file, { kanal, month });
      setPreview(result);
      setStep(2);
    } catch (err) {
      setError(err.message || 'Gagal membaca file laporan penjualan.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!file || !preview || loading) return;

    setLoading(true);
    setError('');

    try {
      const response = await saveSalesImport({ file, preview });
      onSave(response);
    } catch (err) {
      setError(err.message || 'Gagal menyimpan hasil import penjualan.');
      setLoading(false);
    }
  };

  const backToUpload = () => {
    setStep(1);
    setPreview(null);
    setError('');
  };

  return {
    inputRef,
    step,
    file,
    preview,
    error,
    loading,
    dragging,
    channels,
    kanal,
    setKanal,
    month,
    setMonth,
    setDragging,
    chooseFile,
    removeFile,
    goPreview,
    handleSave,
    backToUpload,
  };
}
