const { SERVICE_CATEGORIES } = require('../models/PendingRegistration');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[6-9]\d{9}$/;

const passwordError = (password) => {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must contain at least 8 characters, uppercase, lowercase, a number and a special character.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain at least 8 characters, uppercase, lowercase, a number and a special character.';
  }
  return '';
};

const parseCoordinate = (value, min, max, label) => {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    return { error: `${label} is not a valid coordinate.` };
  }
  return { value: number };
};

const validateRegistration = (body = {}) => {
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').replace(/\D/g, '');
  const role = body.role === 'provider' ? 'provider' : body.role === 'customer' ? 'customer' : '';
  const address = String(body.address || '').trim();
  const password = body.password;
  const confirmPassword = body.confirmPassword;

  if (name.length < 2 || name.length > 50) {
    return { error: 'Enter a full name between 2 and 50 characters.' };
  }
  if (!EMAIL_PATTERN.test(email)) {
    return { error: 'Please enter a valid email address.' };
  }
  if (!PHONE_PATTERN.test(phone)) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  const passwordMessage = passwordError(password);
  if (passwordMessage) return { error: passwordMessage };
  if (password !== confirmPassword) {
    return { error: 'Passwords do not match.' };
  }
  if (!role) {
    return { error: 'Select whether you are registering as a customer or a provider.' };
  }
  if (!address || address.length > 200) {
    return { error: 'Please enter an address of 200 characters or fewer.' };
  }

  const latitude = parseCoordinate(body.latitude, -90, 90, 'Latitude');
  if (latitude?.error) return { error: latitude.error };
  const longitude = parseCoordinate(body.longitude, -180, 180, 'Longitude');
  if (longitude?.error) return { error: longitude.error };

  const value = {
    name,
    email,
    phone,
    password,
    role,
    address,
    latitude: latitude?.value,
    longitude: longitude?.value
  };

  if (role === 'provider') {
    if (!SERVICE_CATEGORIES.includes(body.serviceCategory)) {
      return { error: 'Select a valid service category.' };
    }
    const hourlyRate = Number(body.hourlyRate);
    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0 || hourlyRate > 100000) {
      return { error: 'Enter a valid hourly rate.' };
    }
    const experienceYears = Number(body.experienceYears);
    if (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 60) {
      return { error: 'Enter experience in whole years between 0 and 60.' };
    }
    const bio = String(body.bio || '').trim();
    if (bio.length > 300) {
      return { error: 'Bio cannot exceed 300 characters.' };
    }
    value.serviceCategory = body.serviceCategory;
    value.hourlyRate = hourlyRate;
    value.experienceYears = experienceYears;
    value.bio = bio;
  }

  return { value };
};

module.exports = {
  EMAIL_PATTERN,
  PHONE_PATTERN,
  passwordError,
  validateRegistration
};
