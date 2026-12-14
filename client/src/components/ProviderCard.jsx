import React, { useState } from 'react';
import { formatINR } from '../utils/formatters';
import SaveProfessionalButton from './SaveProfessionalButton';
import {
  Star,
  MapPin,
  Briefcase,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  ArrowUpRight
} from 'lucide-react';

const ProviderCard = ({ provider, onBook, onViewProfile, showSave = false }) => {
  const [expanded, setExpanded] = useState(false);

  if (!provider) return null;

  const displayName =
    provider.name || provider.user?.name || 'Service Specialist';
  const displayCategory =
    provider.category || provider.serviceCategory || 'Home Service';
  const displayAvatar = provider.avatar || provider.user?.avatar || null;
  const availabilityKnown = typeof provider.isAvailable === 'boolean';
  const isAvailable = provider.isAvailable === true;
  const displayPrice = provider.hourlyRate ?? provider.basePrice;
  const rating =
    provider.ratingCount > 0 && typeof provider.rating === 'number' && provider.rating > 0
      ? provider.rating
      : null;
  const reviewCount =
    typeof provider.reviewCount === 'number'
      ? provider.reviewCount
      : typeof provider.totalReviews === 'number'
      ? provider.totalReviews
      : null;
  const experience =
    typeof (provider.experienceYears ?? provider.experience) === 'number' && (provider.experienceYears ?? provider.experience) > 0
      ? (provider.experienceYears ?? provider.experience)
      : null;
  const completedJobs =
    typeof provider.completedJobs === 'number' && provider.completedJobs > 0
      ? provider.completedJobs
      : null;
  const locationText =
    provider.city ||
    provider.location?.address ||
    provider.area ||
    null;
  const distanceKm =
    typeof provider.distance === 'number'
      ? provider.distance
      : typeof provider.distanceKm === 'number'
      ? provider.distanceKm
      : null;
  const skills = Array.isArray(provider.skills)
    ? provider.skills.filter(Boolean)
    : [];

  const handleBookClick = (e) => {
    e.stopPropagation();
    if (onBook) {
      onBook(provider);
    }
  };

  const handleProfileClick = () => {
    if (onViewProfile) {
      onViewProfile(provider);
    } else {
      setExpanded((prev) => !prev);
    }
  };

  return (
    <article className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-md transition-all duration-200 flex flex-col justify-between overflow-hidden">
      {/* Top Content */}
      <div className="p-5">
        {/* Header Row: Avatar, Name, Category & Rating Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {/* Avatar / Initials */}
            <div className="relative shrink-0">
              {displayAvatar ? (
                <img
                  src={displayAvatar}
                  alt={displayName}
                  className="w-13 h-13 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-base font-bold text-slate-800 dark:text-slate-100">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}

              {/* Live Availability Dot */}
              {availabilityKnown && <span
                title={isAvailable ? 'Available now' : 'Currently busy'}
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 ${
                  isAvailable ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />}
            </div>

            {/* Name & Category */}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {displayName}
                </h3>
              </div>

              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {displayCategory}
                </span>

                {availabilityKnown && <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                    isAvailable
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                {isAvailable ? 'Accepting requests' : 'Not accepting requests'}
                </span>}
              </div>
            </div>
          </div>

          {/* Rating Pill (only rendered when rating exists) */}
          {showSave ? <div className="flex shrink-0 items-start gap-2">
            <SaveProfessionalButton providerId={provider._id || provider.user?._id}/>
            {rating !== null && <div className="flex flex-col items-end">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
                <Star className="w-3.5 h-3.5 fill-current" />
                {rating.toFixed(1)}
              </span>
              {reviewCount !== null && reviewCount > 0 && (
                <span className="text-[10px] text-slate-400 mt-1">
                  ({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})
                </span>
              )}
              </div>}
          </div> : rating !== null && <div className="shrink-0 flex flex-col items-end">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 text-xs font-bold"><Star className="w-3.5 h-3.5 fill-current" />{rating.toFixed(1)}</span>
            {reviewCount !== null && reviewCount > 0 && <span className="text-[10px] text-slate-400 mt-1">({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})</span>}
          </div>}
        </div>

        {/* Key Metadata Chips: Experience, Completed Jobs, Location/Distance */}
        {(experience !== null ||
          completedJobs !== null ||
          locationText ||
          distanceKm !== null) && (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            {experience !== null && (
              <span className="inline-flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {experience} {experience === 1 ? 'yr' : 'yrs'} exp
                </span>
              </span>
            )}

            {completedJobs !== null && (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                <span>{completedJobs} jobs done</span>
              </span>
            )}

            {(locationText || distanceKm !== null) && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  {locationText}
                  {locationText && distanceKm !== null ? ' • ' : ''}
                  {distanceKm !== null ? `${distanceKm.toFixed(1)} km away` : ''}
                </span>
              </span>
            )}
          </div>
        )}

        {/* Bio / Service Summary */}
        {(provider.bio || provider.description) && (
          <p
            className={`mt-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed ${
              expanded ? '' : 'line-clamp-2'
            }`}
          >
            {provider.bio || provider.description}
          </p>
        )}

        {/* Skills / Specialties Tags (only rendered when present in API data) */}
        {skills.length > 0 && (
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {(expanded ? skills : skills.slice(0, 3)).map((skill, idx) => (
              <span
                key={`${skill}-${idx}`}
                className="px-2.5 py-0.5 rounded-lg text-[11px] font-medium bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70"
              >
                {skill}
              </span>
            ))}
            {!expanded && skills.length > 3 && (
              <span className="px-2 py-0.5 rounded-lg text-[11px] font-medium text-slate-400">
                +{skills.length - 3} more
              </span>
            )}
          </div>
        )}

        {/* Expandable Quick Details Drawer */}
        {expanded && (
          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400">
            {provider.serviceRadius && (
              <p className="text-[11px] text-slate-500">
                Service coverage radius: up to {provider.serviceRadius} km
              </p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Action Footer */}
      <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        {/* Pricing or Service Status */}
        <div className="min-w-0">
          {typeof displayPrice === 'number' ? (
            <div>
              <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 block">
                Starting Rate
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white">
                {formatINR(displayPrice)}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  {provider.hourlyRate ? '/hr' : ' onwards'}
                </span>
              </span>
            </div>
          ) : (
            <div>
              <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 block">
                Service Quote
              </span>
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Inspect & Quote
              </span>
            </div>
          )}
        </div>

        {/* Actions: View Profile / Expand & Book Now */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleProfileClick}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
          >
            <span>{onViewProfile ? 'Profile' : expanded ? 'Less' : 'Details'}</span>
            {onViewProfile ? (
              <ArrowUpRight className="w-3.5 h-3.5" />
            ) : expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleBookClick}
            disabled={availabilityKnown && !isAvailable}
            className="px-4 py-2 rounded-xl fn-primary-button text-white text-xs font-semibold transition-colors shadow-sm disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {availabilityKnown && !isAvailable ? 'Unavailable' : 'Book Now'}
          </button>
        </div>
      </div>
    </article>
  );
};

export default ProviderCard;
