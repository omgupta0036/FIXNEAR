const statusTime = (booking, status) => booking?.statusHistory?.findLast?.((item) => item.status === status)?.at ||
  [...(booking?.statusHistory || [])].reverse().find((item) => item.status === status)?.at || null;

export const getTrackingJourney = (booking) => {
  const status = booking?.status;
  const arrivedAt = booking?.arrivalConfirmedAt || null;
  const activeStep = status === 'provider_on_the_way' ? (arrivedAt ? 2 : 1)
    : status === 'in_progress' ? 3
      : status === 'completed' ? 4 : 0;
  const definitions = [
    { id: 'accepted', label: 'Booking accepted', timestamp: statusTime(booking, 'accepted') },
    { id: 'provider_on_the_way', label: 'Professional on the way', timestamp: statusTime(booking, 'provider_on_the_way') },
    { id: 'arrived', label: 'Professional arrived', timestamp: arrivedAt },
    { id: 'in_progress', label: 'Service in progress', timestamp: statusTime(booking, 'in_progress') },
    { id: 'completed', label: 'Service completed', timestamp: booking?.completedAt || statusTime(booking, 'completed') }
  ];

  return definitions.map((step, index) => ({
    ...step,
    complete: (index < activeStep && step.id !== 'arrived') || Boolean(step.timestamp),
    current: index === activeStep,
    reached: index <= activeStep || Boolean(step.timestamp)
  }));
};
