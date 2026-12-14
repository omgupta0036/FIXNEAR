import {
  Wrench,
  Zap,
  Hammer,
  Paintbrush,
  Sparkles,
  Tv,
  HelpCircle,
  LayoutGrid,
  Wind,
  Bug,
  RotateCcw,
  SlidersHorizontal
} from 'lucide-react';

const categories = [
  { id: 'all', label: 'All Services', icon: LayoutGrid },
  { id: 'plumber', label: 'Plumbers', icon: Wrench },
  { id: 'electrician', label: 'Electricians', icon: Zap },
  { id: 'carpenter', label: 'Carpenters', icon: Hammer },
  { id: 'ac_repair', label: 'AC Repair', icon: Wind },
  { id: 'painter', label: 'Painters', icon: Paintbrush },
  { id: 'cleaning', label: 'Cleaning', icon: Sparkles },
  { id: 'appliance_repair', label: 'Appliances', icon: Tv },
  { id: 'other', label: 'Handyman', icon: HelpCircle },
  { id: 'pest_control', label: 'Pest Control', icon: Bug }
];

const FilterBar = ({ filters, onChange, onReset }) => {
  const handleCategorySelect = (categoryId) => {
    onChange({ ...filters, category: categoryId });
  };

  return (
    <div className="bg-white rounded-2xl p-5 border border-[#E7EAF2] shadow-xs space-y-5">
      {/* Category Pills Header (Rapido Style Fast Selection) */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <label className="text-xs font-bold text-[#64748B] uppercase tracking-wider flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-brand-green-dark" />
            Select Service Category
          </label>
          <span className="text-xs font-semibold text-brand-green-dark bg-brand-green-soft px-2.5 py-0.5 rounded-full">
            {categories.find((c) => c.id === filters.category)?.label || 'All'}
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-none">
          {categories.map((cat) => {
            const Icon = cat.icon;
            const isSelected = filters.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategorySelect(cat.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  isSelected
                    ? 'bg-brand-gradient text-white shadow-brand shadow-xs scale-102'
                    : 'bg-slate-100/80 text-[#64748B] hover:bg-slate-200/70 hover:text-[#172033]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter Controls Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-4 border-t border-[#E7EAF2]">
        {/* Distance Radius */}
        <div>
          <div className="flex justify-between items-center mb-1.5">
            <span className="text-xs font-semibold text-[#172033]">Search Radius</span>
            <span className="text-xs font-bold text-brand-green-dark bg-brand-green-soft px-2 py-0.5 rounded-md">
              {filters.radiusKm} km
            </span>
          </div>
          <input
            type="range"
            min="1"
            max="50"
            step="1"
            value={filters.radiusKm}
            onChange={(e) => onChange({ ...filters, radiusKm: Number(e.target.value) })}
            className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#269B16]"
          />
          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
            <span>1 km</span>
            <span>25 km</span>
            <span>50 km</span>
          </div>
        </div>

        {/* Max Hourly Rate in INR */}
        <div>
          <span className="block text-xs font-semibold text-[#172033] mb-1.5">Max Rate (₹/hr)</span>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500 font-bold text-xs">
              ₹
            </div>
            <input
              type="number"
              placeholder="e.g. 500"
              value={filters.maxPrice || ''}
              onChange={(e) => onChange({ ...filters, maxPrice: e.target.value })}
              className="w-full pl-7 pr-3 py-1.5 text-xs bg-slate-50 border border-[#E7EAF2] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#269B16]/20 focus:border-brand-green text-[#172033]"
            />
          </div>
        </div>

        {/* Sort By */}
        <div>
          <span className="block text-xs font-semibold text-[#172033] mb-1.5">Sort Results</span>
          <select
            value={filters.sortBy || 'distance'}
            onChange={(e) => onChange({ ...filters, sortBy: e.target.value })}
            className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-[#E7EAF2] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#269B16]/20 focus:border-brand-green text-[#172033]"
          >
            <option value="distance">Proximity (Nearest First)</option>
            <option value="price_low">Price: Low to High</option>
            <option value="price_high">Price: High to Low</option>
          </select>
        </div>

        {/* Available Toggle & Reset Button */}
        <div className="flex items-center sm:items-end justify-between sm:justify-start gap-2 pt-1 sm:pt-0">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={filters.isAvailable || false}
              onChange={(e) => onChange({ ...filters, isAvailable: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600 relative"></div>
            <span className="text-xs font-bold text-[#172033]">Available Now</span>
          </label>

          <button
            type="button"
            onClick={onReset}
            className="p-2 text-slate-400 hover:text-brand-blue hover:bg-brand-green-soft rounded-xl transition cursor-pointer"
            title="Reset Filters"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default FilterBar;
