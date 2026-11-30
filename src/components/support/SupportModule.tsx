import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Code2,
  Cpu,
  ExternalLink,
  FileCode2,
  Headphones,
  Info,
  Layers,
  LifeBuoy,
  Mail,
  MessageSquarePlus,
  Phone,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { OFFICIAL_LOGO_PATH } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import { isValidKuwaitPhone } from '../../lib/gymCalculations';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../types/ragnos';
import { BrandLogo } from '../shared/BrandLogo';
import { KuwaitPhoneInput } from '../shared/KuwaitInputs';
import { ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

const PRIORITY_COLORS: Record<SupportTicketPriority, string> = {
  low: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  normal: 'bg-[#00D9F5]/15 text-[#0077B6] dark:text-[#00D9F5]',
  high: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  critical: 'bg-red-500/15 text-red-600 dark:text-red-400',
};

function ticketStatusTone(status: SupportTicketStatus): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'resolved':
      return 'success';
    case 'in_progress':
      return 'warning';
    case 'open':
      return 'danger';
    case 'closed':
    default:
      return 'neutral';
  }
}

export function SupportModule() {
  const {
    language,
    auth,
    settings,
    zktecoDevices,
    supportTickets,
    createSupportTicket,
    replySupportTicket,
    updateSupportTicketStatus,
    deleteSupportTicket,
  } = useRagnosStore();
  const t = getTranslations(language);

  const [tab, setTab] = useState<'tickets' | 'about_ragnos' | 'about_dev'>('tickets');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string>(supportTickets[0]?.id ?? '');

  // Raise Ticket Modal State
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [category, setCategory] = useState<SupportTicketCategory>('zkteco_hardware');
  const [priority, setPriority] = useState<SupportTicketPriority>('normal');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [affectedModule, setAffectedModule] = useState('Attendance & ZKTeco Gate');
  const [deviceSerial, setDeviceSerial] = useState(zktecoDevices[0]?.serialNumber ?? '');
  const [contactName, setContactName] = useState(auth.displayNameEn);
  const [contactPhone, setContactPhone] = useState(settings.phone);
  const [attachmentUrl, setAttachmentUrl] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState('');

  // Reply state
  const [replyText, setReplyText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SupportTicket | null>(null);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return supportTickets.filter((tkt) => {
      if (statusFilter !== 'all' && tkt.status !== statusFilter) return false;
      if (!q) return true;
      return (
        tkt.ticketNumber.toLowerCase().includes(q) ||
        tkt.subject.toLowerCase().includes(q) ||
        tkt.description.toLowerCase().includes(q) ||
        (tkt.deviceSerial?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [supportTickets, statusFilter, search]);

  const selectedTicket = useMemo(
    () =>
      filteredTickets.find((tkt) => tkt.id === selectedTicketId) ??
      supportTickets.find((tkt) => tkt.id === selectedTicketId) ??
      filteredTickets[0] ??
      null,
    [filteredTickets, supportTickets, selectedTicketId]
  );

  useEffect(() => {
    if (selectedTicket && selectedTicket.id !== selectedTicketId) {
      setSelectedTicketId(selectedTicket.id);
    }
  }, [selectedTicket, selectedTicketId]);

  const openCount = supportTickets.filter((tkt) => tkt.status === 'open').length;
  const inProgressCount = supportTickets.filter((tkt) => tkt.status === 'in_progress').length;
  const resolvedCount = supportTickets.filter(
    (tkt) => tkt.status === 'resolved' || tkt.status === 'closed'
  ).length;

  const openNewTicketModal = (presetCategory: SupportTicketCategory = 'zkteco_hardware') => {
    setCategory(presetCategory);
    setPriority(presetCategory === 'zkteco_hardware' ? 'high' : 'normal');
    setSubject('');
    setDescription('');
    setAffectedModule(
      presetCategory === 'zkteco_hardware'
        ? 'Attendance & ZKTeco Gate'
        : presetCategory === 'billing_kwd'
          ? 'Billing & Receipts'
          : 'Ragnos GymOS'
    );
    setDeviceSerial(zktecoDevices[0]?.serialNumber ?? '');
    setContactName(language === 'ar' ? auth.displayNameAr : auth.displayNameEn);
    setContactPhone(settings.phone);
    setAttachmentUrl(undefined);
    setFormError('');
    setTicketModalOpen(true);
  };

  const handleAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error(language === 'ar' ? 'الحد الأقصى لحجم الصورة ٢ ميجابايت' : 'Max image size is 2 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachmentUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateTicket = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (subject.trim().length < 4 || description.trim().length < 8) {
      setFormError(
        language === 'ar'
          ? 'يرجى إدخال عنوان واضح ووصف تفصيلي للمشكلة'
          : 'Please enter a clear subject and a detailed description (at least 8 characters).'
      );
      return;
    }
    if (contactPhone.trim() !== '' && !isValidKuwaitPhone(contactPhone)) {
      setFormError(
        language === 'ar'
          ? 'يرجى إدخال رقم هاتف كويتي صحيح (٨ أرقام بعد +965)'
          : 'Enter a valid 8-digit Kuwait phone (+965).'
      );
      return;
    }
    const created = createSupportTicket({
      category,
      priority,
      subject,
      description,
      affectedModule,
      deviceSerial,
      contactName,
      contactPhone,
      attachmentUrl,
    });
    setSelectedTicketId(created.id);
    setTicketModalOpen(false);
    setTab('tickets');
    toast.success(
      language === 'ar'
        ? `تم رفع التذكرة بنجاح: ${created.ticketNumber}`
        : `Support ticket raised: ${created.ticketNumber}`
    );
  };

  return (
    <div className="space-y-5">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.support.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.support.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0E1116]">
            {(
              [
                ['tickets', t.support.tabTickets, LifeBuoy],
                ['about_ragnos', t.support.tabAboutRagnos, Info],
                ['about_dev', t.support.tabAboutDev, Code2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === id
                    ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="raise-support-ticket-btn"
            onClick={() => openNewTicketModal('zkteco_hardware')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-bold shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>{t.support.raiseTicket}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Support Tickets Desk */}
      {tab === 'tickets' && (
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{t.support.openTickets}</span>
                <AlertCircle className="h-4 w-4 text-red-500" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-2 text-red-500">
                {openCount}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{t.support.inProgressTickets}</span>
                <Clock className="h-4 w-4 text-amber-500" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-2 text-amber-500">
                {inProgressCount}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{t.support.resolvedTickets}</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-2 text-emerald-500">
                {resolvedCount}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{t.support.slaTarget}</span>
                <Headphones className="h-4 w-4 text-[#00AEEF]" />
              </div>
              <div className="text-xl font-bold font-mono tabular-nums mt-2 text-[#00AEEF]">
                &lt; 15 min
              </div>
            </div>
          </div>

          {/* Search & Status Filters */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  language === 'ar'
                    ? 'ابحث برقم التذكرة (3001...) أو العنوان أو الرقم التسلسلي لجهاز ZKTeco...'
                    : 'Search by Ticket # (3001...), subject, or ZKTeco SN...'
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] ps-10 pe-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
            </div>

            <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
              {(
                [
                  ['all', t.common.all],
                  ['open', t.support.statuses.open],
                  ['in_progress', t.support.statuses.in_progress],
                  ['resolved', t.support.statuses.resolved],
                  ['closed', t.support.statuses.closed],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                    statusFilter === id
                      ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Ticket List + Conversation Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Tickets List */}
            <div className="lg:col-span-5 space-y-2.5">
              {filteredTickets.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F]">
                  <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
                </div>
              ) : (
                filteredTickets.map((tkt) => {
                  const isSelected = selectedTicket?.id === tkt.id;
                  return (
                    <button
                      key={tkt.id}
                      type="button"
                      onClick={() => setSelectedTicketId(tkt.id)}
                      className={`w-full text-start rounded-2xl border p-4 transition-colors space-y-2 ${
                        isSelected
                          ? 'border-[#00D9F5] bg-[#00D9F5]/[0.05] dark:bg-[#11161F]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[#00AEEF]">
                          {tkt.ticketNumber}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${PRIORITY_COLORS[tkt.priority]}`}
                          >
                            {t.support.priorities[tkt.priority]}
                          </span>
                          <StatusText
                            status={ticketStatusTone(tkt.status)}
                            label={t.support.statuses[tkt.status]}
                          />
                        </div>
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                        {tkt.subject}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {tkt.description}
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-slate-400 pt-1">
                        <span>{t.support.categories[tkt.category]}</span>
                        <span className="font-mono">{tkt.updatedAt}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right: Selected Ticket Details & Thread */}
            <div className="lg:col-span-7">
              {!selectedTicket ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-8">
                  <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#00AEEF]">
                          {selectedTicket.ticketNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${PRIORITY_COLORS[selectedTicket.priority]}`}
                        >
                          {t.support.priorities[selectedTicket.priority]}
                        </span>
                        <StatusText
                          status={ticketStatusTone(selectedTicket.status)}
                          label={t.support.statuses[selectedTicket.status]}
                        />
                      </div>
                      <h2 className="text-base font-bold mt-1.5">{selectedTicket.subject}</h2>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        <span>{t.support.categories[selectedTicket.category]}</span>
                        {selectedTicket.affectedModule && (
                          <span>· {selectedTicket.affectedModule}</span>
                        )}
                        {selectedTicket.deviceSerial && (
                          <span className="font-mono">· SN: {selectedTicket.deviceSerial}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedTicket.status !== 'resolved' && (
                        <button
                          type="button"
                          onClick={() => {
                            updateSupportTicketStatus(selectedTicket.id, 'resolved');
                            toast.success(`${selectedTicket.ticketNumber} marked resolved`);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold hover:bg-emerald-500/25"
                        >
                          {t.support.markResolved}
                        </button>
                      )}
                      {selectedTicket.status !== 'closed' && (
                        <button
                          type="button"
                          onClick={() => {
                            updateSupportTicketStatus(selectedTicket.id, 'closed');
                            toast.info(`${selectedTicket.ticketNumber} closed`);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
                        >
                          {t.support.closeTicket}
                        </button>
                      )}
                      {(selectedTicket.status === 'resolved' ||
                        selectedTicket.status === 'closed') && (
                        <button
                          type="button"
                          onClick={() => {
                            updateSupportTicketStatus(selectedTicket.id, 'open');
                            toast.info(`${selectedTicket.ticketNumber} reopened`);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-500 text-[11px] font-medium"
                        >
                          {t.support.reopenTicket}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(selectedTicket)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-500 text-red-500"
                        title={t.common.delete}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Ticket Body + Context */}
                  <div className="rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                      {selectedTicket.description}
                    </p>
                    {selectedTicket.attachmentUrl && (
                      <img
                        src={selectedTicket.attachmentUrl}
                        alt="Ticket attachment"
                        className="max-h-56 rounded-xl border border-slate-300 dark:border-slate-700 object-contain"
                      />
                    )}
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
                      <span>
                        {selectedTicket.contactName} ·{' '}
                        <span className="font-mono">{selectedTicket.contactPhone}</span>
                      </span>
                      <span className="font-mono">{selectedTicket.systemContext}</span>
                    </div>
                  </div>

                  {/* Replies Thread */}
                  <div className="space-y-2.5 max-h-64 overflow-y-auto">
                    {selectedTicket.replies.map((rep) => (
                      <div
                        key={rep.id}
                        className={`rounded-xl p-3 border text-xs ${
                          rep.authorRole === 'ragnos_support'
                            ? 'bg-[#00D9F5]/[0.07] border-[#00D9F5]/30'
                            : 'bg-slate-50 dark:bg-[#090D14] border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-bold flex items-center gap-1.5">
                            {rep.authorRole === 'ragnos_support' ? (
                              <Headphones className="h-3.5 w-3.5 text-[#00AEEF]" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            <span>{rep.authorName}</span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {rep.createdAt}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                          {rep.message}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Reply Composer */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyText.trim()) return;
                      replySupportTicket(selectedTicket.id, replyText, 'club_staff');
                      setReplyText('');
                      toast.success(language === 'ar' ? 'تم إرسال الرد' : 'Reply added');
                    }}
                    className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800"
                  >
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={t.support.replyPlaceholder}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          replySupportTicket(
                            selectedTicket.id,
                            selectedTicket.category === 'zkteco_hardware'
                              ? 'Ragnos ZKTeco Bridge Team checked ADMS heartbeat & relay pulse. Ensure terminal IP is reachable on port 4370 and active members are synced.'
                              : 'Thank you for contacting Ragnos Support. Our engineering team has logged your request and assigned a specialist.',
                            'ragnos_support'
                          );
                          toast.info(t.support.simulateSupportReply);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:border-[#00D9F5]"
                      >
                        <Headphones className="h-3.5 w-3.5 text-[#00AEEF]" />
                        <span>{t.support.simulateSupportReply}</span>
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-bold"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>{t.support.addReply}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: About Ragnos GymOS */}
      {tab === 'about_ragnos' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start gap-4">
              <BrandLogo
                src={OFFICIAL_LOGO_PATH}
                alt="Ragnos GymOS"
                backdrop="dark"
                className="h-20 w-32 rounded-2xl shrink-0"
                imgClassName="p-1"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold tracking-tight">
                    {t.support.aboutRagnosTitle}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#00D9F5]/15 text-[#00AEEF]">
                    v2.6.0 · Build July 2026
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 max-w-2xl leading-relaxed">
                  {t.support.aboutRagnosDesc}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                    <span>
                      {language === 'ar'
                        ? 'ترخيص مؤسسي متعدد الأندية (White-Label)'
                        : 'Multi-Club White-Label Enterprise Edition'}
                    </span>
                  </span>
                  <span className="font-mono">ZKTeco ADMS · &lt;1s Gate</span>
              
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openNewTicketModal('feature_request')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-bold shrink-0"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span>{t.support.raiseTicket}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                icon: Cpu,
                titleEn: 'ZKTeco Sub-1s Biometric Gate Engine',
                titleAr: 'ربط بوابات ZKTeco في أقل من ثانية',
                descEn:
                  'Connects SpeedFace / ProFace turnstiles via ADMS Push & BioTime API. Scans customer face photo, verifies active membership in <1000ms, opens relay, and keeps expired/frozen members locked.',
                descAr:
                  'يربط بوابات SpeedFace و ProFace عبر ADMS Push. يتحقق من بصمة الوجه والعضوية في أقل من ثانية ويفتح البوابة للنشطين فقط.',
              },
              {
                icon: Layers,
                titleEn: 'Complete Club Operations Suite',
                titleAr: 'منظومة تشغيل متكاملة للأندية',
                descEn:
                  '14 integrated modules: Members 360°, Plans, KWD Billing, ZKTeco Attendance, Personal Training, Lockers, Academy, Daily Visitors, Staff Shifts, Inventory, Reports & Support.',
                descAr:
                  '١٤ وحدة مترابطة: الأعضاء، الاشتراكات، الفواتير بالدينار الكويتي، الحضور وبوابات ZKTeco، التدريب الشخصي، الخزائن، الأكاديمية، الزوار، الموظفون، المخزون، والتقارير.',
              },
              {
                icon: ShieldCheck,
                titleEn: 'Kuwait Compliance & Bilingual RTL',
                titleAr: 'متوافق مع الكويت وثنائي اللغة RTL',
                descEn:
                  'Exact KWD 3-decimal (Fils) math, +965 8-digit phone validation, Civil ID masking per role, Ramadan hours banner, Arabic/English Print Studio (A4, 80mm thermal, CR80 IDs).',
                descAr:
                  'حساب دقيق للدينار الكويتي (٣ خانات)، تحقق من هواتف +965، إخفاء الرقم المدني حسب الصلاحية، جدول رمضان، واستوديو طباعة A4 و80 مم.',
              },
            ].map((card, i) => {
              const Icon = card.icon;
              return (
                <div
                  key={i}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 space-y-2.5"
                >
                  <div className="h-10 w-10 rounded-xl bg-[#00D9F5]/10 border border-[#00D9F5]/25 flex items-center justify-center">
                    <Icon className="h-5 w-5 text-[#00AEEF]" />
                  </div>
                  <h3 className="text-sm font-bold">
                    {language === 'ar' ? card.titleAr : card.titleEn}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {language === 'ar' ? card.descAr : card.descEn}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Support SLA & Channels */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/10 flex items-center justify-center">
                <Phone className="h-5 w-5 text-emerald-500" />
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Ragnos Support Desk</div>
                <div className="text-xs font-bold font-mono">+965 510 24652</div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#00D9F5]/10 flex items-center justify-center">
                <Mail className="h-5 w-5 text-[#00AEEF]" />
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Ragnos Support Email</div>
                <div className="text-xs font-bold font-mono">support.ragnos@gmail.com</div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#FF6B2C]/10 flex items-center justify-center">
                <Wrench className="h-5 w-5 text-[#FF6B2C]" />
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Gate / Hardware SLA</div>
                <div className="text-xs font-bold">15 min Critical · 2 hr Standard</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: About Developers */}
      {tab === 'about_dev' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold tracking-tight">
                  {language === 'ar' ? 'فريق هندسة وتطوير نظام راغنوس' : 'Ragnos GymOS Engineering Team'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.support.aboutDevDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewTicketModal('bug_report')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#00D9F5] text-[#00AEEF] hover:bg-[#00D9F5]/10 text-xs font-bold shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>
                  {language === 'ar' ? 'إرسال بلاغ لفريق التطوير' : 'Send Ticket to Developers'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Developer 1: Yasir */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D14] p-5 flex items-start gap-4">
                <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-[#00D9F5] to-[#0077B6] text-[#090D14] font-extrabold text-lg flex items-center justify-center shrink-0 shadow-lg">
                  YA
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold tracking-tight">
                      {language === 'ar'
                        ? 'ياسر · مطور الواجهات والأنظمة الرئيسي'
                        : 'Yasir · Lead Frontend & Systems Architect'}
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#00D9F5]/15 text-[#00AEEF]">
                      <Sparkles className="h-3 w-3" />
                      <span>Frontend &amp; ZKTeco Client</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    {language === 'ar'
                      ? 'متخصص في هندسة واجهات أنظمة إدارة الأندية الرياضية في الكويت، وربط بوابات ZKTeco للتعرف على الوجه (<١ ثانية)، ودعم العربية RTL واستوديو الطباعة الاحترافي.'
                      : 'Systems & UI architect specializing in Kuwait fitness ERP interfaces, ZKTeco biometric gate terminal UX (<1s verification), EN/AR RTL engineering, and A4/80mm Print Studio.'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[#00AEEF]">
                      <FileCode2 className="h-3.5 w-3.5" />
                      <span>github.com/yasir069-cs/Ragnos-GymOS</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <Mail className="h-3.5 w-3.5" />
                      <span className="font-mono">yasir@ragnos.kw</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Developer 2: Aaqib */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D14] p-5 flex items-start gap-4">
                <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-[#FF6B2C] to-amber-500 text-[#090D14] font-extrabold text-lg flex items-center justify-center shrink-0 shadow-lg">
                  AQ
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold tracking-tight">
                      {language === 'ar'
                        ? 'عاقب · مطور الخادم الخلفي وقواعد البيانات'
                        : 'Aaqib · Backend & Database Developer'}
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FF6B2C]/15 text-[#FF6B2C]">
                      <Cpu className="h-3 w-3" />
                      <span>Backend &amp; Database</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    {language === 'ar'
                      ? 'مسؤول عن تصميم قواعد البيانات (Oracle / SQL)، وخدمات REST API، ومزامنة خادم ZKTeco ADMS لتسجيل الدخول والخروج وتحديث لوحة التحكم، وأمن المصادقة والصلاحيات.'
                      : 'Architects relational database schemas (Oracle / SQL), REST API services, ZKTeco ADMS server push & check-in/check-out telemetry pipelines, and PBKDF2 security/RBAC enforcement.'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[#FF6B2C]">
                      <Layers className="h-3.5 w-3.5" />
                      <span>Oracle REST · ZKTeco ADMS Server</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <Mail className="h-3.5 w-3.5" />
                      <span className="font-mono">aaqib@ragnos.kw</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tech Stack & Release Highlights */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Code2 className="h-4 w-4 text-[#00AEEF]" />
                  <span>
                    {language === 'ar' ? 'البنية التقنية للنظام' : 'Core Architecture & Stack'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                  {[
                    'React 19',
                    'TypeScript Strict',
                    'Vite 8',
                    'Tailwind CSS v4',
                    'Zustand State',
                    'ZKTeco ADMS / BioTime Bridge',
                    'Recharts Analytics',
                    'jsPDF + QR Print Studio',
                    'PBKDF2-SHA256 Auth',
                    'Oracle REST Ready',
                  ].map((tech) => (
                    <span
                      key={tech}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#11161F] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Cpu className="h-4 w-4 text-emerald-500" />
                  <span>
                    {language === 'ar' ? 'أحدث التحديثات (v2.6.0)' : 'Recent Engineering Releases'}
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <li>
                    <span className="font-mono text-emerald-500 font-semibold">v2.6.0</span> — ZKTeco
                    SpeedFace/ProFace &lt;1s gate controller, automatic membership verification &amp;
                    Ragnos Support Ticket Desk.
                  </li>
                  <li>
                    <span className="font-mono text-[#00AEEF] font-semibold">v2.5.0</span> — Print
                    Studio (A4, 80mm thermal, CR80 Staff IDs, Member 360° PDF dossiers).
                  </li>
                  <li>
                    <span className="font-mono text-slate-400 font-semibold">v2.4.0</span> — Kuwait
                    KWD 3-decimal billing, tick-based RBAC matrix, and Civil ID masking.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Raise Support Ticket Modal */}
      <ModalDialog
        open={ticketModalOpen}
        onClose={() => setTicketModalOpen(false)}
        title={t.support.newTicketTitle}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateTicket} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{t.support.category}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                {(Object.keys(t.support.categories) as SupportTicketCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {t.support.categories[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.support.priority}</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as SupportTicketPriority)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                {(Object.keys(t.support.priorities) as SupportTicketPriority[]).map((pri) => (
                  <option key={pri} value={pri}>
                    {t.support.priorities[pri]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">{t.support.subject}</label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={
                language === 'ar'
                  ? 'مثال: بوابة ZKTeco الرئيسية لا تفتح عند مسح الوجه'
                  : 'e.g. Men Gate SpeedFace-V5L relay timeout or billing inquiry'
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{t.support.affectedModule}</label>
              <input
                type="text"
                value={affectedModule}
                onChange={(e) => setAffectedModule(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.support.deviceSerial}</label>
              <select
                value={deviceSerial}
                onChange={(e) => setDeviceSerial(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              >
                <option value="">— None / Software Only —</option>
                {zktecoDevices.map((d) => (
                  <option key={d.id} value={d.serialNumber}>
                    {d.serialNumber} ({d.nameEn})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">{t.support.description}</label>
            <textarea
              rows={4}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                language === 'ar'
                  ? 'اشرح المشكلة بالتفصيل، أو رقم العضو أو رسالة الخطأ الظاهرة...'
                  : 'Describe what happened, steps to reproduce, or member/device details...'
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{t.support.contactName}</label>
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="support-contact-phone" className="block text-xs font-medium mb-1">
                {t.support.contactPhone}
              </label>
              <KuwaitPhoneInput
                id="support-contact-phone"
                value={contactPhone}
                onChange={setContactPhone}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#00D9F5] text-xs font-medium cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>{t.support.attachment}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleAttachment}
                className="hidden"
              />
            </label>
            {attachmentUrl && (
              <span className="text-[11px] text-emerald-500 font-medium">
                Screenshot attached ✓
              </span>
            )}
          </div>

          {formError && <p className="text-xs text-red-500 font-medium">{formError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTicketModalOpen(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="submit-support-ticket-btn"
              className="px-4 py-1.5 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-bold"
            >
              {t.support.submitTicket}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteSupportTicket(deleteTarget.id);
          toast.success(`${deleteTarget.ticketNumber} deleted`);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
      />
    </div>
  );
}
