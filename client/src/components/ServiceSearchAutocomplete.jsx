import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { getServiceSuggestions, normalizeServiceSearchText } from '../utils/serviceSearch';

const ServiceSearchAutocomplete = ({ value, onChange, onSelect, ariaLabel = 'Search FixNear services', placeholder = 'Search home services…', inputClassName = '', containerClassName = '', disabled = false }) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef(null);
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);
  const listboxId = useId();
  const suggestions = useMemo(() => getServiceSuggestions(value), [value]);
  const queryReady = normalizeServiceSearchText(value).length >= 2;

  useEffect(() => {
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target) && !dropdownRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, []);

  const showDropdown = !disabled && open && queryReady;

  useLayoutEffect(() => {
    if (!showDropdown) return undefined;
    const updatePosition = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      const dropdown = dropdownRef.current;
      if (!rect || !dropdown) return;
      const below = Math.max(0, window.innerHeight - rect.bottom - 10);
      const above = Math.max(0, rect.top - 10);
      const openUpward = below < 220 && above > below;
      const availableHeight = Math.max(120, Math.min(384, openUpward ? above : below));
      Object.assign(dropdown.style, {
        left: `${rect.left}px`, width: `${rect.width}px`, maxHeight: `${availableHeight}px`,
        top: openUpward ? 'auto' : `${rect.bottom + 8}px`,
        bottom: openUpward ? `${window.innerHeight - rect.top + 8}px` : 'auto'
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => { window.removeEventListener('resize', updatePosition); window.removeEventListener('scroll', updatePosition, true); };
  }, [showDropdown, value]);

  const choose = (suggestion) => {
    setOpen(false);
    setActiveIndex(-1);
    onSelect?.(suggestion.categoryId, suggestion);
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') { setOpen(false); setActiveIndex(-1); return; }
    if (event.key === 'ArrowDown' && open && suggestions.length) {
      event.preventDefault(); setActiveIndex((current) => (current + 1) % suggestions.length); return;
    }
    if (event.key === 'ArrowUp' && open && suggestions.length) {
      event.preventDefault(); setActiveIndex((current) => (current <= 0 ? suggestions.length - 1 : current - 1)); return;
    }
    if (event.key === 'Enter' && open && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault(); choose(suggestions[activeIndex]);
    }
  };

  return <div ref={rootRef} className={`service-search-autocomplete ${containerClassName}`}>
    <Search aria-hidden="true" size={18} className="service-search-autocomplete__icon"/>
    <input
      ref={inputRef}
      type="search"
      value={value}
      disabled={disabled}
      onChange={(event) => { onChange(event.target.value); setActiveIndex(-1); setOpen(true); }}
      onFocus={() => setOpen(true)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={ariaLabel}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={showDropdown}
      aria-controls={listboxId}
      aria-activedescendant={activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined}
      className={`service-search-autocomplete__input ${inputClassName}`}
    />
    {showDropdown && createPortal(<div ref={dropdownRef} id={listboxId} role="listbox" aria-label="Matching FixNear service categories" className="service-search-autocomplete__dropdown">
      {suggestions.length ? suggestions.map((suggestion, index) => {
        const Icon = suggestion.icon || Search;
        return <button
          id={`${listboxId}-${index}`}
          key={suggestion.categoryId}
          type="button"
          role="option"
          aria-selected={activeIndex === index}
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => choose(suggestion)}
          className={`service-search-autocomplete__option ${activeIndex === index ? 'is-active' : ''}`}
        >
          <span className="service-search-autocomplete__category-icon"><Icon size={17}/></span>
          <span className="service-search-autocomplete__option-copy"><b>{suggestion.label}</b><small>{suggestion.description}</small><small className="service-search-autocomplete__matched">Matching phrase: <mark>{suggestion.matchedPhrase}</mark></small></span>
        </button>;
      }) : <p className="service-search-autocomplete__empty" role="status">No matching services found. Try another keyword.</p>}
    </div>, document.body)}
  </div>;
};

export default ServiceSearchAutocomplete;
