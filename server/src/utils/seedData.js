const User = require('../models/User');

// Demo accounts are pre-verified so existing booking and login tests keep working.
const createVerifiedUser = (data) => User.create({
  ...data,
  isActive: true,
  emailVerified: true,
  phoneVerified: true
});

const seedDemoUsers = async () => {
  try {
    // Replace the legacy whole-location geospatial index. Address-only profiles
    // now omit coordinates until the user explicitly shares a real location.
    try {
      await User.collection.dropIndex('location_2dsphere');
    } catch (error) {
      if (![26, 27].includes(error.code) && error.codeName !== 'IndexNotFound' && error.codeName !== 'NamespaceNotFound') throw error;
    }
    await User.createIndexes();

    const demoProfiles = [
      ['customer@fixnear.com', 'Aarav Sharma', '9876500101', null],
      ['provider@fixnear.com', 'Riya Verma, Electrician', '9876500199', 600],
      ['rajesh.plumber@fixnear.com', 'Rajesh Kumar, Plumber', '9876500202', 500],
      ['amit.carpenter@fixnear.com', 'Amit Sharma, Carpenter', '9876500303', 550],
      ['david.plumber@fixnear.com', 'Dev Patel, Plumber', '9876500404', 700],
      ['elena.painter@fixnear.com', 'Ananya Rao, Painter', '9876500505', 450],
      ['metro.electrician@fixnear.com', 'Arjun Singh, Electrician', '9876500606', 800],
      ['cleanmaster@fixnear.com', 'Neha Joshi, Home Cleaning', '9876500707', 400],
      ['express.appliance@fixnear.com', 'Kabir Mehta, Appliance Repair', '9876500808', 650],
      ['coolair.ac@fixnear.com', 'Ishita Das, AC Technician', '9876500888', 700],
      ['far.handyman@fixnear.com', 'Vikram Nair, Home Services', '9876500909', 350]
    ];
    const profilesByEmail = new Map(demoProfiles.map(([email, name, phone, hourlyRate]) => [email, { name, phone, hourlyRate }]));
    const oldUsers = await User.find({ dashboardDataVersion: { $ne: 1 } }).select('_id email role location.coordinates +dashboardDataVersion');
    for (const user of oldUsers) {
      const demo = profilesByEmail.get(user.email);
      const hasDefaultCoordinates = user.location?.coordinates?.[0] === 77.2090 && user.location?.coordinates?.[1] === 28.6139;
      const set = { dashboardDataVersion: 1 };
      const unset = {};
      if (hasDefaultCoordinates || demo) unset['location.coordinates'] = 1;
      if (user.role === 'provider') {
        set.isAvailable = false;
        unset.rating = 1;
        unset.ratingCount = 1;
      }
      if (demo) {
        set.name = demo.name;
        set.phone = demo.phone;
        if (demo.hourlyRate) set.hourlyRate = demo.hourlyRate;
      }
      await User.updateOne({ _id: user._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
    }

    const existingCount = await User.countDocuments({ role: 'provider' });
    if (existingCount >= 5) {
      console.log(`[Seed] Provider collection already populated (${existingCount} providers).`);
      return;
    }

    // Clean existing providers and demo accounts to ensure fresh, clean coordinates
    await User.deleteMany({
      email: {
        $in: [
          'customer@fixnear.com',
          'provider@fixnear.com',
          'rajesh.plumber@fixnear.com',
          'amit.carpenter@fixnear.com',
          'david.plumber@fixnear.com',
          'elena.painter@fixnear.com',
          'metro.electrician@fixnear.com',
          'cleanmaster@fixnear.com',
          'express.appliance@fixnear.com',
          'coolair.ac@fixnear.com',
          'far.handyman@fixnear.com'
        ]
      }
    });

    console.log('[Seed] Seeding Indian demo users without simulated GPS or ratings...');

    // 1. Customer Demo
    await createVerifiedUser({
      name: 'Aarav Sharma',
      email: 'customer@fixnear.com',
      password: 'password123',
      role: 'customer',
      phone: '9876500101',
      location: {
        type: 'Point',
        address: 'Connaught Place Central, New Delhi'
      }
    });

    // 2. Riya Verma, Electrician (~0.8 km)
    await createVerifiedUser({
      name: 'Riya Verma, Electrician',
      email: 'provider@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500199',
      serviceCategory: 'electrician',
      hourlyRate: 600,
      experienceYears: 6,
      bio: 'Licensed electrician with 6+ years experience in wiring, panel repairs, and emergency fixes.',
      location: {
        type: 'Point',
        address: 'North Radial Road, Connaught Place'
      },
      isAvailable: false
    });

    // 3. Rajesh Kumar, Plumber (~1.0 km)
    await createVerifiedUser({
      name: 'Rajesh Kumar, Plumber',
      email: 'rajesh.plumber@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500202',
      serviceCategory: 'plumber',
      hourlyRate: 500,
      experienceYears: 8,
      bio: 'Expert in leak detection, pipe fitting, sanitary installations, and fixture repair.',
      location: {
        type: 'Point',
        address: 'Barakhamba Road Avenue'
      },
      isAvailable: false
    });

    // 4. Amit Woodworks & Carpentry (~2.3 km)
    await createVerifiedUser({
      name: 'Amit Sharma, Carpenter',
      email: 'amit.carpenter@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500303',
      serviceCategory: 'carpenter',
      hourlyRate: 550,
      experienceYears: 5,
      bio: 'Custom furniture repair, door hanging, cabinet installation, and wood polishing.',
      location: {
        type: 'Point',
        address: 'Mandi House Circle'
      },
      isAvailable: false
    });

    // 5. David Rapid Plumber (~3.2 km, Currently Offline/Busy)
    await createVerifiedUser({
      name: 'Dev Patel, Plumber',
      email: 'david.plumber@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500404',
      serviceCategory: 'plumber',
      hourlyRate: 700,
      experienceYears: 4,
      bio: '24/7 emergency water heater and clogged drain response.',
      location: {
        type: 'Point',
        address: 'Pragati Maidan Sector'
      },
      isAvailable: false
    });

    // 6. Ananya Rao, Painter (~2.4 km)
    await createVerifiedUser({
      name: 'Ananya Rao, Painter',
      email: 'elena.painter@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500505',
      serviceCategory: 'painter',
      hourlyRate: 450,
      experienceYears: 7,
      bio: 'Interior and exterior painting, drywall patching, and textured finishes.',
      location: {
        type: 'Point',
        address: 'Pusa Road Extension'
      },
      isAvailable: false
    });

    // 7. Arjun Singh, Electrician (~5.2 km)
    await createVerifiedUser({
      name: 'Arjun Singh, Electrician',
      email: 'metro.electrician@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500606',
      serviceCategory: 'electrician',
      hourlyRate: 800,
      experienceYears: 3,
      bio: 'Smart home lighting, EV charger installation, and fuse box upgrades.',
      location: {
        type: 'Point',
        address: 'Lajpat Nagar South'
      },
      isAvailable: false
    });

    // 8. Neha Joshi, Home Cleaning (~3.8 km)
    await createVerifiedUser({
      name: 'Neha Joshi, Home Cleaning',
      email: 'cleanmaster@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500707',
      serviceCategory: 'cleaning',
      hourlyRate: 400,
      experienceYears: 4,
      bio: 'Deep home cleaning, kitchen & sofa sanitization, bathroom scrub and vacuuming.',
      location: {
        type: 'Point',
        address: 'Chanakyapuri Colony'
      },
      isAvailable: false
    });

    // 9. Kabir Mehta, Appliance Repair (~6.4 km)
    await createVerifiedUser({
      name: 'Kabir Mehta, Appliance Repair',
      email: 'express.appliance@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500808',
      serviceCategory: 'appliance_repair',
      hourlyRate: 650,
      experienceYears: 9,
      bio: 'Washing machines, microwave ovens, refrigerators, and AC servicing.',
      location: {
        type: 'Point',
        address: 'Yamuna Bank Complex'
      },
      isAvailable: false
    });

    // 10. CoolAir HVAC & AC Repair (~2.7 km)
    await createVerifiedUser({
      name: 'Ishita Das, AC Technician',
      email: 'coolair.ac@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500888',
      serviceCategory: 'ac_repair',
      hourlyRate: 700,
      experienceYears: 7,
      bio: 'Split & window AC installation, compressor diagnosis, gas charging, and filter tune-ups.',
      location: {
        type: 'Point',
        address: 'Mandi House Central Zone'
      },
      isAvailable: false
    });

    // 10. Far Away Handyman (~15.2 km)
    await createVerifiedUser({
      name: 'Vikram Nair, Home Services',
      email: 'far.handyman@fixnear.com',
      password: 'password123',
      role: 'provider',
      phone: '9876500909',
      serviceCategory: 'other',
      hourlyRate: 350,
      experienceYears: 2,
      bio: 'General handyman tasks, picture hanging, door knobs, and minor repairs.',
      location: {
        type: 'Point',
        address: 'Noida Sector 18 Outer'
      },
      isAvailable: false
    });

    console.log('[Seed] 9 Indian demo service providers seeded.');
  } catch (err) {
    console.error('[Seed] Demo profile or database index initialization failed.');
    throw err;
  }
};

module.exports = { seedDemoUsers };
