import { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { searchText, selectPrediction } from '../lib/mapsPlaces';
import './SearchBox.css';

const MAX_RESULTS = 5; // 자동완성이 보이는 수와 같다. 몇 곳을 받아도 검색 요청은 한 번이다

/** 고른 장소나 Enter로 찾은 장소들을 onFound에 배열로 넘긴다. */
export default function SearchBox({ onFound }) {
  const lib = useMapsLibrary('places');
  const map = useMap(); // 검색창은 지도 밖에 있지만 지도가 하나라 그 지도를 받는다
  const session = useRef(null);
  const revision = useRef(0);
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState([]);
  const [index, setIndex] = useState(-1);
  const [error, setError] = useState('');

  function reset() {
    revision.current++;
    session.current = null;
    setChoices([]);
    setIndex(-1);
  }

  useEffect(() => {
    if (!lib || !query.trim()) return;
    const current = revision.current;
    const timer = setTimeout(async () => {
      if (current !== revision.current) return;
      try {
        session.current ??= new lib.AutocompleteSessionToken();
        const bounds = map?.getBounds();
        const { suggestions } = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query.trim(), sessionToken: session.current, language: 'ko',
          ...(bounds && { locationBias: bounds }),
        });
        if (current === revision.current) {
          setChoices(suggestions.map(s => s.placePrediction).filter(Boolean));
        }
      } catch {
        if (current === revision.current) setError('자동완성을 사용할 수 없습니다. Enter로 검색하세요.');
      }
    }, 300);
    return () => { clearTimeout(timer); revision.current++; };
  }, [lib, map, query]);

  async function choose(prediction) {
    if (!lib || !query.trim()) return;
    reset();
    const current = revision.current;
    try {
      const places = prediction
        ? [await selectPrediction(prediction)].filter(Boolean)
        : await searchText(lib, query, MAX_RESULTS, map?.getBounds());
      if (current !== revision.current) return;
      if (!places.length) return setError('검색 결과가 없습니다.');
      setError('');
      setQuery('');
      onFound(places);
    } catch {
      if (current === revision.current) setError('장소 검색에 실패했습니다.');
    }
  }

  function handleKey(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      choose(choices[index]);
    } else if (event.key === 'Escape') {
      reset();
    } else if (choices.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      setIndex(i => event.key === 'ArrowUp' ? (i <= 0 ? choices.length - 1 : i - 1) : (i + 1) % choices.length);
    }
  }

  return (
    <div className="searchbox-container">
      <input className="searchbox-input" placeholder="장소나 주소 검색"
        aria-label="장소 검색" role="combobox" aria-autocomplete="list"
        aria-expanded={choices.length > 0} aria-controls="place-suggestions"
        aria-activedescendant={index >= 0 ? 'place-choice-' + index : undefined}
        value={query} onKeyDown={handleKey}
        onChange={event => {
          revision.current++;
          if (!event.target.value.trim()) session.current = null;
          setChoices([]);
          setIndex(-1);
          setError('');
          setQuery(event.target.value);
        }}
        onBlur={() => { if (choices.length) reset(); }} />
      <div id="place-suggestions" role="listbox">
        {choices.map((choice, i) => (
          <button key={choice.placeId} id={'place-choice-' + i} type="button" tabIndex={-1}
            role="option" aria-selected={index === i} onMouseDown={event => event.preventDefault()}
            onClick={() => choose(choice)}>
            <strong>{(choice.mainText ?? choice.text).toString()}</strong>
            {choice.secondaryText && <span>{choice.secondaryText.toString()}</span>}
          </button>
        ))}
      </div>
      {error && <p role="status">{error}</p>}
    </div>
  );
}
