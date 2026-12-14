export const JOB_FILTERS = Object.freeze([
  { id: 'all', label: 'All Jobs' }, { id: 'pending', label: 'New Requests' }, { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' }, { id: 'cancelled', label: 'Cancelled' }, { id: 'rejected', label: 'Rejected' }
]);

export const isActiveProviderJob = (booking) => ['accepted', 'provider_on_the_way', 'in_progress'].includes(booking?.status);

export const getProviderJobCounts = (bookings = []) => ({
  all: bookings.length,
  pending: bookings.filter((booking) => booking.status === 'pending').length,
  active: bookings.filter(isActiveProviderJob).length,
  completed: bookings.filter((booking) => booking.status === 'completed').length,
  cancelled: bookings.filter((booking) => booking.status === 'cancelled').length,
  rejected: bookings.filter((booking) => booking.status === 'rejected').length
});

export const filterProviderJobs = (bookings = [], filter = 'all') => {
  if (filter === 'all') return bookings;
  if (filter === 'active') return bookings.filter(isActiveProviderJob);
  return bookings.filter((booking) => booking.status === filter);
};
