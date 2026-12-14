const ACTIVE_TRACKING_STATUSES = new Set(['accepted', 'provider_on_the_way', 'in_progress']);
const CANCELLABLE_STATUSES = new Set(['pending', 'accepted', 'provider_on_the_way', 'in_progress']);

export const canCustomerOpenTracking = (booking) => ACTIVE_TRACKING_STATUSES.has(booking?.status);
export const canCustomerCancelBooking = (booking) => CANCELLABLE_STATUSES.has(booking?.status);
export const canShowVerifiedProviderPhone = (provider) => provider?.phoneVerified === true && Boolean(provider.phone);
