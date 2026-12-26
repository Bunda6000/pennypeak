import {
  type AiStatusResponse,
  type CommitImportResponse,
  convertWith,
  maskLongNumbers,
  RATE_CURRENCIES,
  type ReadBillResponse,
} from '@pennypeak/shared';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { EitherDay } from '../../components/EitherDay';
import { SearchSelect } from '../../components/SearchSelect';
import { useOnlineStatus } from '../../components/useOnlineStatus';
import { UndoToast, useUndoable } from '../../components/useUndoable';
import { localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { currencyName } from '../../currencyName';
import { formatForeign, formatMoney, getCurrency } from '../../money';
import { formatDueDate } from '../obligations/obligationText';
import { rateText } from '../../rateText';
import { useAuth } from '../auth/AuthContext';
import { editableAmount, parseMinor } from '../spending/amount';
import { anyUnsure, readBillAiChoice, unsureOf, writeBillAiChoice, type Unsure } from './billAi';
import { readInvoiceText } from './invoiceText';
import { readPdf } from './readPdf';
import { onReaderLoaded, readerLoadedBefore, readPhoto, warmUpReader } from './readPhoto';
import { readTrip, rememberTrip } from './receiptMoney';
import { suggestCategory } from './suggestCategory';
import { CategorySelect } from './CategorySelect';
import { LiveCamera, liveCameraSupported } from './LiveCamera';
import { merchantKey } from './merchant';
import {
  knownShop,
  receiptKey,
  rememberReceipt,
  rememberShop,
  seenReceipt,
  taxNumbers,
} from './scanMemory';
import { useRates } from './useRates';
import { useSmartData } from './useSmartData';

/** Who filled a field: amber still to answer, blue the AI's suggestion, green the person's own. */
type Mark = 'empty' | 'suggested' | 'set' | undefined;
type Marks = { merchant: Mark; amount: Mark; day: Mark };
const NO_MARKS: Marks = { merchant: undefined, amount: undefined, day: undefined };
type Ai = {
  phase: 'idle' | 'consent' | 'asking' | 'done' | 'limit' | 'failed';
  /** Checks left today, once the AI has answered. */
  left: number | null;
};
const AI_IDLE: Ai = { phase: 'idle', left: null };

type Step = { name: 'pick' } | { name: 'reading' } | { name: 'review'; readFailed: boolean };

const input = 'mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2';
const primary =
  'min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50';

/**
 * Scan a bill: the photo is read on this device and never uploaded. The camera opens at once; when
 * the merchant is known (its category remembered) one tap on Save is all it takes, otherwise the
 * person checks the details first. Only the confirmed expense is saved, a few seconds after the tap
 * so it can be taken back, and the camera stays open for the next bill.
 */
/**
 * Photos are read on the device by an engine that is loaded the first time it is needed. Until
 * that has happened once, say what that means: it needs a connection once, and after that it does
 * not. Shown where the person chooses a photo, so it is read before the action, not after a failure.
 */
function ReaderNote() {
  const { t } = useT();
  const { mode } = useAuth();
  const online = useOnlineStatus();
  const [loaded, setLoaded] = useState(readerLoadedBefore);
  useEffect(() => onReaderLoaded(() => setLoaded(true)), []);
  if (loaded) return null;
  if (!online) {
    return (
      <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        {t('scan.offlineNote')}
      </p>
    );
  }
  return mode === 'device' ? (
    <p className="mt-3 text-xs text-gray-600">{t('scan.deviceReaderHint')}</p>
  ) : null;
}

export function ScanBillPage() {
  const { state, authedGet, authedSend } = useAuth();
  const country = state.status === 'authenticated' ? (state.user.country ?? null) : null;
  const { t } = useT();
  const navigate = useNavigate();
  const undoable = useUndoable();
  const [saved, setSaved] = useState(0);
  const [lastSaved, setLastSaved] = useState('');
  const [lost, setLost] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const shutter = useRef<(() => void) | null>(null);
  const nextSave = useRef(0);
  const onCameraUnavailable = useCallback(() => setCameraFailed(true), []);
  const data = useSmartData();
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<{
    reference: string | null;
    dueDate: string | null;
  } | null>(null);
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(localDay());
  const own: string = getCurrency();
  /** What the receipt is in; its total is converted when that is not the person's own currency. */
  const [currency, setCurrency] = useState(own);
  /** The amount in their own currency, when the person types it instead of the rate. */
  const [ownText, setOwnText] = useState<string | null>(null);
  /** The two days the receipt could be from, until the person says which. */
  const [dayOptions, setDayOptions] = useState<string[]>([]);
  const [askDay, setAskDay] = useState(false);
  /** Opens the currency list as soon as the details open. */
  const [askCurrency, setAskCurrency] = useState(false);
  const typed = useRef({ amount: false, day: false });
  const [picked, setPicked] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** How far the reading has got, 0 to 1. */
  const [progress, setProgress] = useState(0);
  /** Everything the reader found on the bill, kept so the category can be guessed from its items. */
  const [scanText, setScanText] = useState('');
  const [scanParsed, setScanParsed] = useState('');
  // This receipt was already saved on this phone (same fiscal number, date and minute).
  const [duplicate, setDuplicate] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const receiptRef = useRef<string | null>(null);
  const taxRef = useRef<string[]>([]);
  // Help from the AI for fields the reader could not find (opt-in, a few checks a day).
  const [marks, setMarks] = useState<Marks>(NO_MARKS);
  const marksRef = useRef<Marks>(NO_MARKS);
  const [ai, setAi] = useState<Ai>(AI_IDLE);
  const waiting = useRef<{ text: string; unsure: Unsure } | null>(null);
  const scanId = useRef(0);
  const previewRef = useRef<string | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  // The photo is dropped from memory as soon as it is not needed.
  const discard = () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreview(null);
    setFileName(null);
  };
  useEffect(() => discard, []);
  // Load the reading engine while the person is still framing the bill.
  useEffect(() => warmUpReader(), []);

  const key = merchantKey(merchant);
  const rule = data.status === 'ready' && key ? data.rules.get(key) : undefined;

  // When the merchant is one the app has learned, its category is chosen for the person.
  const learnedCategory = rule?.type === 'expense' ? (rule.categoryId ?? '') : '';
  const remembered = picked === null && learnedCategory !== '';
  // Not learned yet: guess from the shop and what was bought. A guess only fills the form in; it is
  // never saved on one tap, the person confirms it.
  const suggestion =
    data.status === 'ready' && picked === null && learnedCategory === ''
      ? suggestCategory(merchant, scanText, data.groups)
      : null;
  const categoryId = picked ?? (learnedCategory || (suggestion?.categoryId ?? ''));
  const setCategoryId = setPicked;

  const minor = parseMinor(amount);
  const foreign = currency !== own;
  const rates = useRates(day, foreign && step.name === 'review');
  const converted =
    foreign && rates && minor !== null ? convertWith(rates, minor, currency, own) : null;
  /** What is saved: the amount in the person's own currency. */
  const ownMinor = !foreign
    ? minor
    : ownText !== null
      ? parseMinor(ownText)
      : (converted?.amountMinor ?? null);
  const rateLine =
    converted && minor !== null
      ? t('scan.rate', {
          original: formatForeign(minor, currency),
          rate: rateText(converted.rate),
          day: formatDueDate({ dueDate: converted.rateDay }),
        })
      : null;
  const waitingForRate = foreign && rates === undefined && ownText === null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    discard();
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      setFileName(file.name);
    } else {
      setFileName(null);
      const url = URL.createObjectURL(file);
      previewRef.current = url;
      setPreview(url);
    }
    setInvoice(null);
    setEditing(false);
    changeMarks(NO_MARKS);
    setAi(AI_IDLE);
    scanId.current += 1;
    const thisScan = scanId.current;
    setProgress(0.02);
    setStep({ name: 'reading' });
    try {
      const text = await (isPdf ? readPdf(file, setProgress) : readPhoto(file, setProgress));
      setScanText(text);
      const read = readInvoiceText(text, place());
      // A shop the person already confirmed is recognised by its tax number, which OCR reads far
      // more reliably than a name; its name is then theirs, not the reader's guess.
      taxRef.current = taxNumbers(text);
      const known = knownShop(taxRef.current);
      const bill = known ? { ...read, merchant: known } : read;
      receiptRef.current = receiptKey(text);
      setDuplicate(receiptRef.current !== null && seenReceipt(receiptRef.current));
      setScanParsed(JSON.stringify(bill, null, 2));
      setMerchant(bill.merchant);
      setAmount(bill.amount === null ? '' : String(bill.amount).replace('.', ','));
      setCurrency(bill.currency ?? own);
      showDay(bill);
      setInvoice(bill.isInvoice ? { reference: bill.reference, dueDate: bill.dueDate } : null);
      setStep({ name: 'review', readFailed: bill.amount === null });
      const unsure = unsureOf(bill, localDay(), text);
      if (anyUnsure(unsure)) {
        changeMarks({
          merchant: unsure.merchant ? 'empty' : undefined,
          amount: unsure.amount ? 'empty' : undefined,
          day: unsure.day ? 'empty' : undefined,
        });
        void helpWithUnclear(text, unsure, thisScan);
      }
    } catch {
      setStep({ name: 'review', readFailed: true });
    }
  }

  const place = (chosen?: string) => ({
    country,
    currency: own,
    trip: readTrip(localDay()),
    ...(chosen && { chosen }),
  });

  /** An expense cannot be in the future, and an invoice's own date is often its due date. */
  function showDay({ date, dateOptions }: { date: string | null; dateOptions: string[] }) {
    const today = localDay();
    const possible = dateOptions.filter((option) => option <= today);
    setDay(
      [date, possible.length === 1 ? possible[0] : null].find((d) => d && d <= today) || today,
    );
    setDayOptions(possible.length === 2 ? possible : []);
    setAskDay(false);
  }

  /** The person says what the receipt is in. The next ones that do not say are taken as the same. */
  function pickCurrency(next: string) {
    setCurrency(next);
    setOwnText(null);
    setAskCurrency(false);
    rememberTrip(next === own ? null : next, localDay());
    if (!scanText) return;
    // Dates and prices are written differently elsewhere; what the person typed stays.
    const again = readInvoiceText(scanText, place(next));
    if (!typed.current.day && marksRef.current.day !== 'suggested') showDay(again);
    if (!typed.current.amount && marksRef.current.amount !== 'suggested' && again.amount !== null) {
      setAmount(String(again.amount).replace('.', ','));
    }
  }

  function changeMarks(next: Marks) {
    marksRef.current = next;
    setMarks(next);
  }

  /** The person typed in a field: whoever filled it before, it is now their own answer. */
  function touch(field: keyof Marks) {
    if (field !== 'merchant') typed.current[field] = true;
    if (marksRef.current[field]) changeMarks({ ...marksRef.current, [field]: 'set' });
  }

  /** When the AI may look at an unclear receipt: only with the person's say-so, and only if offered. */
  async function helpWithUnclear(text: string, unsure: Unsure, forScan: number) {
    const choice = readBillAiChoice();
    if (choice === 'off') return;
    try {
      const status = await authedGet<AiStatusResponse>('/smart-import/ai-status');
      if (!status.available || forScan !== scanId.current) return;
    } catch {
      return;
    }
    if (choice === null) {
      waiting.current = { text, unsure };
      setAi({ phase: 'consent', left: null });
      return;
    }
    await askAi(text, unsure, forScan);
  }

  async function askAi(text: string, unsure: Unsure, forScan: number) {
    setAi({ phase: 'asking', left: null });
    let reply: ReadBillResponse;
    try {
      reply = await authedSend<ReadBillResponse>('POST', '/smart-import/bill', {
        text: maskLongNumbers(text),
        day: localDay(),
      });
    } catch {
      if (forScan === scanId.current) setAi({ phase: 'failed', left: null });
      return;
    }
    if (forScan !== scanId.current) return;
    if (reply.limitReached) {
      setAi({ phase: 'limit', left: 0 });
      return;
    }
    const guess = reply.guess;
    if (reply.failed || !guess) {
      setAi({ phase: 'failed', left: reply.left });
      return;
    }
    // Only fields still waiting for an answer are filled; anything the person already typed stays.
    const next = { ...marksRef.current };
    if (unsure.merchant && guess.merchant && next.merchant === 'empty') {
      setMerchant(guess.merchant);
      next.merchant = 'suggested';
    }
    if (unsure.amount && guess.total !== null && next.amount === 'empty') {
      setAmount(String(guess.total).replace('.', ','));
      next.amount = 'suggested';
    }
    if (unsure.day && guess.date && guess.date <= localDay() && next.day === 'empty') {
      setDay(guess.date);
      next.day = 'suggested';
    }
    changeMarks(next);
    setAi({ phase: 'done', left: reply.left });
  }

  function answerConsent(on: boolean) {
    writeBillAiChoice(on ? 'on' : 'off');
    const pending = waiting.current;
    waiting.current = null;
    if (on && pending) void askAi(pending.text, pending.unsure, scanId.current);
    else setAi(AI_IDLE);
  }

  /** Queues the expense; it is sent after a few seconds unless the person takes it back. */
  function queueSave(): boolean {
    if (minor === null || minor < 1) {
      setError(t('scan.errAmount'));
      return false;
    }
    if (ownMinor === null || ownMinor < 1) {
      setError(t('inbox.amountMissing'));
      return false;
    }
    if (dayOptions.length > 0) {
      setAskDay(true);
      return false;
    }
    if (!categoryId) {
      setError(t('scan.errCategory'));
      return false;
    }
    setError(null);
    setLost(false);
    const payload = {
      expenses: [
        {
          categoryId,
          amountMinor: ownMinor,
          occurredOn: day,
          note: [merchant.trim(), invoice?.reference, foreign && formatForeign(minor, currency)]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 200),
        },
      ],
      rules: remember && key.length >= 2 ? [{ key, type: 'expense', categoryId }] : [],
    };
    if (receiptRef.current) rememberReceipt(receiptRef.current);
    rememberShop(taxRef.current, merchant);
    const what = [merchant.trim() || t('scan.billFallback'), formatMoney(ownMinor)].join(' · ');
    nextSave.current += 1;
    setLastSaved(t('scan.saved', { what }));
    undoable.defer({
      id: String(nextSave.current),
      message: t('scan.saved', { what }),
      commit: async () => {
        try {
          await authedSend<CommitImportResponse>('POST', '/smart-import/commit', payload);
        } catch {
          setLost(true);
          setSaved((count) => Math.max(0, count - 1));
        }
      },
    });
    setSaved((count) => count + 1);
    again();
    return true;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    queueSave();
  }

  function takeBack() {
    undoable.undo();
    setSaved((count) => Math.max(0, count - 1));
  }

  /** Back to where the person came from. Anything waiting to be saved is sent as the page closes. */
  function leave() {
    const history = window.history.state as { idx?: number } | null;
    if (history?.idx && history.idx > 0) void navigate(-1);
    else void navigate('/');
  }

  const currencies = useMemo(
    () => RATE_CURRENCIES.map((code) => ({ value: code, label: currencyName(code) })),
    [],
  );

  const categoryName = (id: string) =>
    data.status === 'ready'
      ? (data.groups.flatMap((group) => group.categories).find((item) => item.id === id)?.name ??
        '')
      : '';

  function again() {
    discard();
    setMerchant('');
    setAmount('');
    setCurrency(own);
    setOwnText(null);
    setDayOptions([]);
    setAskDay(false);
    setAskCurrency(false);
    typed.current = { amount: false, day: false };
    setPicked(null);
    setEditing(false);
    changeMarks(NO_MARKS);
    setAi(AI_IDLE);
    waiting.current = null;
    receiptRef.current = null;
    taxRef.current = [];
    setDuplicate(false);
    setZoomed(false);
    scanId.current += 1;
    setStep({ name: 'pick' });
  }

  const quick =
    step.name === 'review' &&
    !step.readFailed &&
    !editing &&
    merchant.trim() !== '' &&
    minor !== null &&
    minor >= 1 &&
    // Abroad: the rate is known, or on its way.
    (!foreign || rates !== null) &&
    dayOptions.length === 0 &&
    remembered &&
    marks.merchant !== 'suggested' &&
    marks.amount !== 'suggested' &&
    marks.amount !== 'empty';
  const liveCamera = liveCameraSupported() && !cameraFailed;
  const bar = 'absolute inset-x-0 top-0 flex h-16 items-center justify-between px-2';
  const barButton = 'flex min-h-12 min-w-12 items-center justify-center rounded-xl px-3 text-white';

  return (
    <section className="mx-auto max-w-md p-4 md:p-6">
      <Link to="/bills?tab=expenses" className="text-sm text-emerald-700 underline">
        {t('exp.backBills')}
      </Link>
      <h1 className="mt-3 font-display text-xl font-bold sm:text-2xl">{t('scan.title')}</h1>
      <p className="mt-1 text-sm text-gray-600">{t('scan.privacy')}</p>

      {data.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}
      {data.status === 'error' && (
        <>
          <p role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
            {t('scan.errLoad')}
          </p>
          <Link
            to="/expenses/new"
            className="mt-2 inline-flex min-h-11 items-center text-sm text-emerald-800 underline"
          >
            {t('scan.typeIt')}
          </Link>
        </>
      )}
      {lost && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {t('scan.lostSave')}
        </p>
      )}

      {data.status === 'ready' && step.name === 'pick' && !liveCamera && (
        <div className="mt-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-sm font-medium text-gray-700">{t('scan.choose')}</p>
          <input
            ref={cameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            data-testid="bill-camera"
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <input
            ref={galleryInput}
            type="file"
            accept="image/*,application/pdf"
            hidden
            data-testid="bill-gallery"
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => cameraInput.current?.click()}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 font-medium text-white hover:bg-emerald-800"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 8h3l2-3h6l2 3h3v11H4zM12 11a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z" />
              </svg>
              {t('scan.takePhoto')}
            </button>
            <button
              type="button"
              onClick={() => galleryInput.current?.click()}
              className="flex min-h-12 flex-1 items-center justify-center rounded-xl border border-emerald-700 bg-white px-4 font-medium text-emerald-700 hover:bg-emerald-50"
            >
              {t('scan.fromGallery')}
            </button>
          </div>
          <p className="mt-3 text-xs text-gray-600">{t('scan.hint')}</p>
          <ReaderNote />
          <Link
            to="/expenses/new"
            className="mt-2 inline-flex min-h-11 items-center text-sm text-emerald-800 underline"
          >
            {t('scan.typeIt')}
          </Link>
        </div>
      )}

      {data.status === 'ready' && step.name === 'pick' && liveCamera && (
        <LiveCamera
          onCapture={(file) => void onFile(file)}
          onUnavailable={onCameraUnavailable}
          shutterRef={shutter}
        >
          <div className={bar}>
            <button
              type="button"
              aria-label={t('scan.close')}
              onClick={leave}
              className={barButton}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <span className="font-display font-semibold">{t('scan.fab')}</span>
            {saved > 0 ? (
              <button type="button" onClick={leave} className={`${barButton} font-medium`}>
                {t('scan.done')}
              </button>
            ) : (
              <span className="w-12" />
            )}
          </div>
          {saved > 0 && (
            <p className="absolute inset-x-0 top-16 text-center">
              <span className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-black">
                {t('scan.savedCount', { n: saved })}
              </span>
            </p>
          )}
          <div className="absolute inset-x-0 bottom-0 flex h-40 items-center justify-between px-6">
            <div className="flex min-w-28 flex-col text-sm font-medium">
              <button
                type="button"
                onClick={() => galleryInput.current?.click()}
                className="flex min-h-12 items-center text-left"
              >
                {t('scan.fromGalleryShort')}
              </button>
              <Link to="/expenses/new" className="flex min-h-12 items-center text-emerald-500">
                {t('scan.typeIt')}
              </Link>
            </div>
            <button
              type="button"
              aria-label={t('scan.shutter')}
              onClick={() => shutter.current?.()}
              className="flex size-[76px] items-center justify-center rounded-full border-4 border-white"
            >
              <span className="size-14 rounded-full bg-white" />
            </button>
            <span className="min-w-28" />
          </div>
        </LiveCamera>
      )}
      {data.status === 'ready' && step.name === 'pick' && liveCamera && (
        <input
          ref={galleryInput}
          type="file"
          accept="image/*,application/pdf"
          hidden
          data-testid="bill-gallery"
          onChange={(event) => void onFile(event.target.files?.[0])}
        />
      )}

      {step.name === 'reading' && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black px-8 text-center text-white">
          {preview && (
            <img
              src={preview}
              alt=""
              className="absolute inset-0 size-full object-contain opacity-50"
            />
          )}
          {/* Plain colours on purpose: the theme turns "text-white" dark, which hid this text. */}
          <div
            className="relative w-full max-w-xs rounded-3xl px-6 py-5"
            style={{ background: 'rgba(11,11,10,0.88)', color: '#f4efe0' }}
          >
            <p role="status" className="text-lg font-semibold">
              {t('scan.reading')}
            </p>
            <div
              role="progressbar"
              aria-label={t('scan.reading')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              className="mt-4 h-3 overflow-hidden rounded-full"
              style={{ background: '#2a2312' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-out"
                style={{ width: `${Math.round(progress * 100)}%`, background: '#f4c04e' }}
              />
            </div>
            <p className="mt-2 text-right text-sm tabular-nums" style={{ color: '#a39c85' }}>
              {Math.round(progress * 100)}%
            </p>
          </div>
        </div>
      )}

      {data.status === 'ready' && quick && (
        <div className="fixed inset-0 z-40 bg-black">
          {preview && (
            <img
              src={preview}
              alt=""
              className="absolute inset-0 size-full object-contain opacity-40"
            />
          )}
          <div className="absolute inset-x-0 bottom-0 mx-auto max-w-md rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
            {duplicate && (
              <p role="status" className="mb-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-900">
                {t('scan.duplicate')}
              </p>
            )}
            <p className="text-sm text-gray-600">{t('scan.readFromBill')}</p>
            <p className="mt-1 font-display text-xl font-semibold">{merchant.trim()}</p>
            <p className="mt-1 font-display text-4xl font-bold">
              {ownMinor === null ? formatForeign(minor, currency) : formatMoney(ownMinor)}
            </p>
            {foreign && (
              <p role="status" className="mt-1 text-sm text-gray-600">
                {rateLine ?? t('scan.rateLoading')}
              </p>
            )}
            <dl className="mt-3 text-sm">
              {invoice?.dueDate && (
                <div className="flex min-h-10 items-center justify-between border-t border-gray-200">
                  <dt className="text-gray-600">{t('scan.due')}</dt>
                  <dd className="font-medium">{invoice.dueDate}</dd>
                </div>
              )}
              <div className="flex min-h-10 items-center justify-between border-t border-gray-200">
                <dt className="text-gray-600">{t('scan.date')}</dt>
                <dd className="font-medium">
                  {ai.phase === 'asking' && marks.day === 'empty' ? (
                    <span role="status" className="text-gray-600">
                      {t('scan.ai.checkingShort')}
                    </span>
                  ) : (
                    <>
                      {day}
                      {marks.day === 'suggested' && (
                        <span className="ml-2 text-xs text-sky-700">{t('scan.ai.tag')}</span>
                      )}
                    </>
                  )}
                </dd>
              </div>
              <div className="flex min-h-10 items-center justify-between border-t border-gray-200">
                <dt className="text-gray-600">{t('scan.category')}</dt>
                <dd className="font-medium">
                  {remembered
                    ? t('scan.categoryRemembered', { name: categoryName(categoryId) })
                    : categoryName(categoryId)}
                </dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => queueSave()}
              disabled={ai.phase === 'asking' || waitingForRate}
              className="mt-3 min-h-[52px] w-full rounded-2xl bg-emerald-700 font-semibold text-white disabled:opacity-60"
            >
              {t('scan.saveOne')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (foreign && ownMinor !== null) setOwnText(editableAmount(ownMinor));
                setEditing(true);
              }}
              className={
                foreign
                  ? 'mt-2 min-h-[52px] w-full rounded-2xl border border-gray-300 bg-white font-medium text-gray-800'
                  : 'mt-1 min-h-11 w-full text-sm text-emerald-800 underline'
              }
            >
              {t(foreign ? 'inbox.changeAmount' : 'scan.editDetails')}
            </button>
            {foreign && (
              <button
                type="button"
                onClick={() => {
                  setAskCurrency(true);
                  setEditing(true);
                }}
                className="mt-1 min-h-11 w-full text-sm text-emerald-800 underline"
              >
                {t('scan.notCurrency', { currency })}
              </button>
            )}
          </div>
        </div>
      )}

      {data.status === 'ready' && step.name === 'review' && !quick && (
        <form
          onSubmit={save}
          className="mt-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
        >
          {step.readFailed && (
            <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              {t('scan.readFailed')}
            </p>
          )}
          {duplicate && (
            <p role="status" className="mb-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-900">
              {t('scan.duplicate')}
            </p>
          )}
          <AiNote ai={ai} t={t} />
          {fileName && (
            <p className="mb-4 truncate rounded-xl bg-gray-100 p-3 text-sm text-gray-800">
              {t('scan.fileName', { name: fileName })}
            </p>
          )}
          {invoice && (invoice.reference || invoice.dueDate) && (
            <p className="mb-3 text-sm text-gray-700">
              {[
                invoice.reference && t('scan.invoiceRef', { ref: invoice.reference }),
                invoice.dueDate && t('scan.invoiceDue', { due: invoice.dueDate }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {preview && (
            <button
              type="button"
              onClick={() => setZoomed(true)}
              aria-label={t('scan.zoom')}
              className="mb-4 block w-full"
            >
              <img
                src={preview}
                alt={t('scan.photoAlt')}
                className="max-h-48 w-full rounded-xl object-contain"
              />
            </button>
          )}
          {preview && zoomed && (
            <div className="fixed inset-0 z-50 overflow-auto bg-black" data-testid="photo-zoom">
              <button
                type="button"
                onClick={() => setZoomed(false)}
                aria-label={t('scan.zoomClose')}
                className="fixed top-3 right-3 z-10 flex size-12 items-center justify-center rounded-full bg-white text-black"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <img src={preview} alt={t('scan.photoAlt')} className="block w-[220%] max-w-none" />
            </div>
          )}
          {scanText && (
            <details className="mb-4 text-xs text-gray-600" data-testid="scan-debug">
              <summary className="cursor-pointer">Show what was read</summary>
              <p className="mt-2 font-medium">Raw text from the photo</p>
              <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/10 p-2">
                {scanText}
              </pre>
              <p className="mt-2 font-medium">What the app took from it</p>
              <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-black/10 p-2">
                {scanParsed}
              </pre>
            </details>
          )}
          <p className="text-sm font-medium text-gray-800">{t('scan.check')}</p>

          <label htmlFor="scan-merchant" className="mt-3 block text-sm font-medium text-gray-700">
            {t('scan.merchant')}
          </label>
          <input
            id="scan-merchant"
            className={input}
            data-tone={marks.merchant}
            value={merchant}
            maxLength={60}
            onChange={(e) => {
              setMerchant(e.target.value);
              touch('merchant');
            }}
          />

          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label htmlFor="scan-amount" className="block text-sm font-medium text-gray-700">
                {t('scan.amount')}
              </label>
              <input
                id="scan-amount"
                inputMode="decimal"
                className={input}
                data-tone={marks.amount}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  touch('amount');
                }}
              />
            </div>
          </div>

          <label htmlFor="scan-currency" className="mt-3 block text-sm font-medium text-gray-700">
            {t('scan.receiptCurrency')}
          </label>
          <SearchSelect
            id="scan-currency"
            options={currencies}
            value={currency}
            onChange={pickCurrency}
            placeholder={t('scan.receiptCurrency')}
            search={t('scan.currencySearch')}
            startOpen={askCurrency}
          />
          {foreign && minor !== null && minor >= 1 && (
            <div className="mt-3 rounded-xl bg-gray-50 p-3 text-sm">
              {ownText === null && rates !== null ? (
                <>
                  <p role="status" className="font-medium text-gray-900">
                    {ownMinor === null ? t('scan.rateLoading') : formatMoney(ownMinor)}
                  </p>
                  {rateLine && <p className="text-gray-600">{rateLine}</p>}
                  {ownMinor !== null && (
                    <button
                      type="button"
                      onClick={() => setOwnText(editableAmount(ownMinor))}
                      className="min-h-11 text-emerald-800 underline"
                    >
                      {t('inbox.changeAmount')}
                    </button>
                  )}
                </>
              ) : (
                <>
                  {rates === null && <p className="mb-2 text-gray-700">{t('scan.noRate')}</p>}
                  <label htmlFor="scan-own" className="block font-medium text-gray-700">
                    {t('inbox.amountIn', { currency: own })}
                  </label>
                  <input
                    id="scan-own"
                    inputMode="decimal"
                    autoComplete="off"
                    className={input}
                    value={ownText ?? ''}
                    onChange={(e) => setOwnText(e.target.value)}
                  />
                  {rateLine && <p className="mt-1 text-gray-600">{rateLine}</p>}
                </>
              )}
            </div>
          )}

          {dayOptions.length === 2 ? (
            <EitherDay
              options={dayOptions}
              value=""
              missing={askDay}
              onChange={(chosen) => {
                setDay(chosen);
                setDayOptions([]);
                touch('day');
              }}
            />
          ) : (
            <>
              <label htmlFor="scan-day" className="mt-3 block text-sm font-medium text-gray-700">
                {t('scan.date')}
              </label>
              <input
                id="scan-day"
                type="date"
                max={localDay()}
                className={input}
                data-tone={marks.day}
                value={day}
                onChange={(e) => {
                  setDay(e.target.value);
                  touch('day');
                }}
              />
              {marks.day === 'suggested' && (
                <p className="mt-1 text-xs text-sky-700">{t('scan.ai.suggested')}</p>
              )}
            </>
          )}

          <label htmlFor="scan-category" className="mt-3 block text-sm font-medium text-gray-700">
            {key ? t('scan.question', { merchant: merchant.trim() }) : t('scan.questionPlain')}
          </label>
          <div className="mt-1">
            <CategorySelect
              id="scan-category"
              groups={data.groups}
              allGroups={data.allGroups}
              onCreate={data.addCategory}
              onCreateGroup={data.addGroup}
              value={categoryId}
              onChange={setCategoryId}
              placeholder={t('scan.choosePlaceholder')}
            />
          </div>
          {remembered && <p className="mt-1 text-xs text-emerald-800">{t('scan.remembered')}</p>}
          {suggestion && (
            <p className="mt-1 text-xs text-emerald-800">
              {t('scan.suggested', { word: suggestion.because })}
            </p>
          )}

          {key && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              {t('scan.remember')}
            </label>
          )}

          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <button type="submit" className={primary} disabled={waitingForRate}>
              {t('scan.save')}
            </button>
            <button
              type="button"
              onClick={again}
              className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm"
            >
              {t('scan.cancel')}
            </button>
          </div>
        </form>
      )}

      {ai.phase === 'consent' && (
        <div
          role="dialog"
          aria-label={t('scan.ai.sheetTitle')}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl"
        >
          <h2 className="font-display text-lg font-semibold">{t('scan.ai.sheetTitle')}</h2>
          <p className="mt-2 text-sm text-gray-700">{t('scan.ai.sheetBody')}</p>
          <div className="mt-4 flex gap-2">
            <button type="button" className={primary} onClick={() => answerConsent(true)}>
              {t('scan.ai.turnOn')}
            </button>
            <button
              type="button"
              className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm"
              onClick={() => answerConsent(false)}
            >
              {t('scan.ai.notNow')}
            </button>
          </div>
          <p className="mt-3 text-xs text-gray-600">{t('scan.ai.settingsNote')}</p>
        </div>
      )}

      {undoable.hiddenId !== null && <UndoToast message={lastSaved} onUndo={takeBack} />}
    </section>
  );
}

/** One quiet line about the AI's help: checking, how many checks are left, or why it did not help. */
function AiNote({ ai, t }: { ai: Ai; t: ReturnType<typeof useT>['t'] }) {
  if (ai.phase === 'asking') {
    return (
      <p role="status" className="mb-3 flex items-center gap-2 text-sm text-gray-700">
        <span
          aria-hidden="true"
          className="inline-block size-3.5 animate-spin rounded-full border-2 border-gray-300 border-t-amber-500"
        />
        {t('scan.ai.checking')}
      </p>
    );
  }
  if (ai.phase === 'done' && ai.left !== null) {
    return <p className="mb-3 text-xs text-gray-600">{t('scan.ai.left', { n: ai.left })}</p>;
  }
  if (ai.phase === 'limit') {
    return (
      <p role="status" className="mb-3 rounded-xl bg-gray-100 p-3 text-xs text-gray-700">
        {t('scan.ai.limit')}
      </p>
    );
  }
  if (ai.phase === 'failed') {
    return <p className="mb-3 text-xs text-gray-600">{t('scan.ai.failed')}</p>;
  }
  return null;
}
