import { useState } from 'react';
import { CheckCircle2, Mail, MapPin, Phone, ScanBarcode, ShieldCheck, Smartphone } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

export function AboutView({ onOpenScanner }: { onOpenScanner: () => void }) {
  return (
    <div className="mx-auto max-w-6xl space-y-12 px-4 py-12 sm:px-6 lg:px-8">
      <div className="grid gap-8 rounded-2xl bg-[#0B132B] p-8 text-white lg:grid-cols-12 lg:p-12">
        <div className="space-y-4 lg:col-span-7">
          <p className="text-xs font-semibold tracking-wider text-orange-400 uppercase">
            About MobileMart
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Zero-Guesswork Mobile Accessories Powered by Exact Hardware Verification
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
            MobileMart was built to eliminate mismatched phone cases, incompatible charger wattages, and misleading third-party listings. Every accessory in our catalog is tied to exact barcodes, device dimensions, connector protocols, and admin-approved compatibility records.
          </p>
        </div>
        <div className="flex flex-col justify-center gap-3 rounded-xl border border-slate-700 bg-[#132043] p-6 lg:col-span-5">
          <div className="flex items-start gap-3">
            <ScanBarcode className="mt-0.5 h-5 w-5 shrink-0 text-orange-400" />
            <div>
              <div className="text-sm font-semibold">Exact Barcode Matching</div>
              <p className="text-xs text-slate-300">
                Scan EAN-13, EAN-8, UPC-A, UPC-E, or Code 128 barcodes for instant exact-SKU verification.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-blue-400" />
            <div>
              <div className="text-sm font-semibold">Model-Specific Fit Matrix</div>
              <p className="text-xs text-slate-300">
                Only admin-approved matches verified against phone dimensions and charging wattage appear as compatible.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <div className="text-sm font-semibold">Honest OEM Separation</div>
              <p className="text-xs text-slate-300">
                Original manufacturer accessories are strictly separated from verified third-party brands.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenScanner}
            className="mt-2 rounded-lg bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
          >
            Launch Barcode Scanner
          </button>
        </div>
      </div>
    </div>
  );
}

export function ContactView() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buildWhatsappUrl = (n: string, em: string, sub: string, msg: string) => {
    const text = [
      '*MobileMart Support Inquiry*',
      `Name: ${n.trim()}`,
      `Email: ${em.trim()}`,
      `Subject: ${sub.trim()}`,
      `Message: ${msg.trim()}`,
    ].join('\n');
    return `https://wa.me/918807536827?text=${encodeURIComponent(text)}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const whatsappUrl = buildWhatsappUrl(name, email, subject, message);

    // Trigger direct anchor navigation synchronously within user gesture (avoids window.open)
    const link = document.createElement('a');
    link.href = whatsappUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    try {
      await apiFetch('/api/contact', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ name, email, subject, message }),
      });
      setLastWhatsappUrl(whatsappUrl);
      setSent(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setLastWhatsappUrl(whatsappUrl);
      setError(err instanceof Error ? err.message : 'Unable to save message.');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <h1 className="text-3xl font-bold text-slate-900">Contact MobileMart</h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Need help confirming compatibility for a newly released handset, tracking an order, or reporting a retail barcode? Reach our hardware verification desk directly.
          </p>
          <div className="space-y-3 pt-4 text-sm text-slate-700">
            <div className="flex items-center gap-3">
              <Mail className="h-4 w-4 text-orange-600" />
              <span>support@mobilemart.store</span>
            </div>
            <div className="flex items-center gap-3">
              <Phone className="h-4 w-4 text-orange-600" />
              <span>88075 36827</span>
            </div>
            <div className="flex items-center gap-3">
              <MapPin className="h-4 w-4 text-orange-600" />
              <span>Hardware Verification Center · Austin, TX</span>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Send a Support Message</h2>
            <span className="text-xs font-medium text-emerald-700">
              WhatsApp: +91 88075 36827
            </span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Your Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Subject</label>
            <input
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Compatibility check for Galaxy A15"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Message</label>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}
          {sent && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Message prepared for WhatsApp (+91 88075 36827) and saved.</span>
              </div>
              {lastWhatsappUrl && (
                <a
                  href={lastWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Open WhatsApp Chat
                </a>
              )}
            </div>
          )}

          <button
            type="submit"
            className="rounded-xl bg-[#0B132B] px-5 py-3 text-sm font-semibold text-white hover:bg-orange-600"
          >
            Send to WhatsApp
          </button>
        </form>
      </div>
    </div>
  );
}
