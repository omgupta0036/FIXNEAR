const PROVIDER_ACTION_LABELS = Object.freeze({
  accepted: 'Accept',
  rejected: 'Decline',
  provider_on_the_way: 'On the way',
  in_progress: 'Start Work',
  completed: 'Complete job'
});

export const getProviderStatusActions = (booking) => {
  if (!Array.isArray(booking?.allowedProviderStatuses)) return [];
  return booking.allowedProviderStatuses
    .filter((status) => status !== booking.status && PROVIDER_ACTION_LABELS[status])
    .map((status) => ({ status, label: PROVIDER_ACTION_LABELS[status] }));
};

export const canProviderTransition = (booking, nextStatus) =>
  Boolean(booking) && booking.status !== nextStatus &&
  Array.isArray(booking.allowedProviderStatuses) &&
  booking.allowedProviderStatuses.includes(nextStatus);
