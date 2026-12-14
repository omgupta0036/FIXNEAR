import {
  X,
  MapPin,
  CheckCircle2,
  XCircle,
  Calendar,
  Navigation,
} from 'lucide-react';
import { formatINR } from '../utils/formatters';

const categoryLabels = {
  plumber: 'Plumbing & Drainage',
  electrician: 'Electrical & Power Systems',
  carpenter: 'Carpentry & Woodwork',
  painter: 'Painting & Finishing',
  cleaning: 'Deep Cleaning & Sanitization',
  appliance_repair: 'Appliance Diagnostics & Repair',
  ac_repair: 'HVAC & Air Conditioning',
  pest_control: 'Pest Control',
  other: 'General Handyman Maintenance'
};

const ProviderProfileModal = ({ provider, onClose, onBook, onCenterOnMap }) => {
  if (!provider) return null;

  const categoryName = categoryLabels[provider.serviceCategory] || 'Home Maintenance';

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="relative bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-2xl border border-[#E7EAF2] animate-in zoom-in-95 duration-200">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header Profile Section */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pb-6 border-b border-[#E7EAF2]">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-tr from-[#269B16] to-[#0754A5] text-white flex items-center justify-center font-bold text-2xl shadow-brand shrink-0">
            {provider.name?.charAt(0).toUpperCase() || 'P'}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h3 className="text-xl font-extrabold text-[#172033] tracking-tight">
                {provider.name}
              </h3>
            </div>

            <p className="text-sm font-semibold text-brand-green-dark mb-2">{categoryName}</p>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
              {provider.ratingCount > 0 && typeof provider.rating === 'number' && <span className="text-xs">{provider.rating.toFixed(1)} ({provider.ratingCount} reviews)</span>}

              {provider.distanceKm !== undefined && (
                <span className="flex items-center gap-1 text-[#0754A5] font-semibold">
                  <Navigation className="w-3.5 h-3.5" />
                  {provider.distanceKm} km away
                </span>
              )}

              <span
                className={`inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-full text-[11px] ${
                  provider.isAvailable
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {provider.isAvailable ? (
                  <>
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Accepting Bookings
                  </>
                ) : (
                  <>
                    <XCircle className="w-3 h-3 text-slate-400" />
                    Currently Unavailable
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Rate & Experience Highlights (INR Format) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 my-5">
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-[#E7EAF2]">
            <span className="text-[11px] font-bold text-[#64748B] block uppercase tracking-wider">
              Standard Visiting Rate
            </span>
            <span className="text-xl font-extrabold text-[#172033] mt-0.5 block">
              {formatINR(provider.hourlyRate)}
              <span className="text-xs font-semibold text-[#64748B]"> /hr</span>
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-[#E7EAF2]">
            <span className="text-[11px] font-bold text-[#64748B] block uppercase tracking-wider">
              Experience
            </span>
            <span className="text-xl font-extrabold text-[#172033] mt-0.5 block">
              {provider.experienceYears || 3}+
              <span className="text-xs font-semibold text-[#64748B]"> Years</span>
            </span>
          </div>

        </div>

        {/* Bio / Description */}
        <div className="mb-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
            About the Provider
          </h4>
          <p className="text-sm text-[#172033] leading-relaxed bg-[#F8FAFC] p-4 rounded-2xl border border-[#E7EAF2]">
            {provider.bio || 'No profile description provided.'}
          </p>
        </div>

        {/* Service Location / Base */}
        <div className="mb-6 flex items-center justify-between text-xs text-[#64748B] bg-slate-50 p-3 rounded-xl border border-[#E7EAF2]">
          <div className="flex items-center gap-2 truncate">
            <MapPin className="w-4 h-4 text-brand-green-dark shrink-0" />
            <span className="truncate">
              Service Base: <strong className="text-[#172033]">{provider.location?.address || 'Not provided'}</strong>
            </span>
          </div>
          {onCenterOnMap && (
            <button
              type="button"
              onClick={() => {
                onCenterOnMap(provider);
                onClose();
              }}
              className="text-brand-green-dark hover:text-[#0754A5] font-bold text-xs shrink-0 underline cursor-pointer"
            >
              View on Map
            </button>
          )}
        </div>

        {/* Actions Footer */}
        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 px-4 rounded-xl border border-[#E7EAF2] text-sm font-semibold text-[#64748B] hover:bg-slate-50 transition cursor-pointer"
          >
            Back to Search
          </button>
          <button
            type="button"
            onClick={() => {
              onBook(provider);
              onClose();
            }}
            disabled={!provider.isAvailable}
            className={`flex-1 py-3 px-4 rounded-xl text-sm font-bold text-white transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer ${
              provider.isAvailable
                ? 'bg-brand-gradient hover:opacity-95 shadow-brand'
                : 'bg-slate-300 cursor-not-allowed text-slate-500'
            }`}
          >
            <Calendar className="w-4 h-4" />
            {provider.isAvailable ? 'Book Service Now' : 'Currently Unavailable'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProviderProfileModal;
