package com.example.project.route.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.example.project.global.exception.CustomException;
import com.example.project.place.domain.Place;
import com.example.project.route.domain.CustomPlace;
import com.example.project.route.domain.RouteDay;
import com.example.project.route.domain.RoutePlace;
import com.example.project.route.domain.Travel;
import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.dto.RouteCreateRequestDto.SimplePlaceDto;
import com.example.project.route.dto.RouteDayDto;
import com.example.project.route.dto.RouteDayDto.LodgingRequest;

/** 일정에서 날짜별로 저장하는 내용. 요청과 저장된 일정을 같은 모양으로 바꿔 검사, 비교, 저장에 함께 씁니다. */
record RouteContent(List<Day> days) {

    private static final Set<String> PLANS = Set.of("A", "B", "C");
    private static final Set<String> MODES = Set.of("WALK", "TRANSIT", "BUS", "CAR");
    private static final Set<String> SOURCES = Set.of("manual", "transitous");
    private static final Pattern TIME = Pattern.compile("([01]\\d|2[0-3]):[0-5]\\d");
    private static final int DAY_MINUTES = 24 * 60;
    private static final int MAX_NAME = 100;
    private static final int MAX_PLACE_ID = 255; // place.google_place_id 열의 길이
    /** 화면은 5일까지 고릅니다. */
    private static final int MAX_DAYS = 30;
    /** 다른 안과 남은 장소까지 합친 수. 5일 내내 세 안과 남은 장소를 12곳씩 채우면 240곳입니다. */
    private static final int MAX_STOPS = 500;

    /** Google 장소 ID와 직접 찍은 장소 중 하나만 있습니다. */
    record Spot(String placeId, CustomPlace custom) {
    }

    record Stop(Spot spot, Integer stayMin, boolean optional, Travel travel, Travel returnTravel) {
    }

    /** @param stops 안의 글자마다 장소 목록. 장소가 없는 안도 빈 목록으로 있습니다. 어느 안에도 없는 장소는 S이고 있을 때만 넣습니다. */
    record Day(String startTime, String endTime, Spot lodging, String plan, SortedMap<String, List<Stop>> stops) {

        /** A안 하나만 있고 나머지가 빈 값인 날 */
        static Day empty() {
            return new Day(null, null, null, RoutePlace.FIRST_PLAN, emptyPlans(RoutePlace.FIRST_PLAN));
        }

        /** 장소 말고는 저장할 값이 없는지 */
        boolean isPlain() {
            return startTime == null && endTime == null && lodging == null && RoutePlace.FIRST_PLAN.equals(plans());
        }

        /** 있는 안의 글자를 이어 쓴 것. 예: AB */
        String plans() {
            return stops.keySet().stream().filter(PLANS::contains).collect(Collectors.joining());
        }

        private Day withChosen(List<Stop> chosen, boolean last) {
            SortedMap<String, List<Stop>> changed = new TreeMap<>(stops);
            changed.put(plan, chosen);
            return new Day(startTime, endTime, last ? null : lodging, plan, changed);
        }
    }

    /**
     * 요청의 내용. days가 없으면 장소 말고는 기본값입니다. 장소 목록이 없는 요청은 빈 내용입니다.
     * 날짜와 장소 수의 상한은 요청에만 있습니다. 더 크게 저장된 일정도 열 수 있습니다.
     *
     * @throws CustomException 저장할 수 없는 값이 있을 때
     */
    static RouteContent of(RouteCreateRequestDto dto) {
        List<List<SimplePlaceDto>> places = dto.getPlaces();
        if (places == null) {
            return new RouteContent(List.of());
        }
        require(places.size() <= MAX_DAYS, "일정은 " + MAX_DAYS + "일까지 저장할 수 있습니다.");
        var sent = dto.getDays();
        require(sent == null || sent.size() == places.size(), "날짜별 정보의 개수가 일정의 날 수와 다릅니다.");
        List<Day> days = new ArrayList<>();
        for (int i = 0; i < places.size(); i++) {
            List<Stop> chosen = stops(places.get(i));
            days.add(sent == null ? Day.empty().withChosen(chosen, false) : day(sent.get(i), chosen, i == places.size() - 1));
        }
        int stops = days.stream().flatMap(day -> day.stops().values().stream()).mapToInt(List::size).sum();
        require(stops <= MAX_STOPS, "일정 하나에는 다른 안까지 합쳐 " + MAX_STOPS + "곳까지 담을 수 있습니다.");
        return new RouteContent(days);
    }

    /** 저장된 일정의 내용 */
    static RouteContent of(int totalDays, List<RoutePlace> places, List<RouteDay> routeDays) {
        List<Day> days = new ArrayList<>();
        for (int i = 0; i < totalDays; i++) {
            days.add(Day.empty());
        }
        for (RouteDay day : routeDays) {
            if (day.getDayIndex() > totalDays) {
                continue;
            }
            Spot lodging = day.getLodgingPlace() == null && day.getLodgingCustom() == null
                    ? null : spot(day.getLodgingPlace(), day.getLodgingCustom());
            days.set(day.getDayIndex() - 1, new Day(day.getStartTime(), day.getEndTime(), lodging, day.getPlan(),
                    emptyPlans(day.getPlans())));
        }
        for (RoutePlace rp : places) {
            if (rp.getDayIndex() < 1 || rp.getDayIndex() > totalDays) {
                continue; // 상세 화면에도 보이지 않는 줄
            }
            days.get(rp.getDayIndex() - 1).stops().computeIfAbsent(rp.getPlan(), plan -> new ArrayList<>())
                    .add(new Stop(spot(rp.getPlace(), rp.getCustom()), rp.getStayMin(), rp.isOptional(),
                            rp.getTravel(), rp.getReturnTravel()));
        }
        return new RouteContent(days);
    }

    /** days가 없는 수정. 저장된 값은 두고 고른 안의 장소만 바꿉니다. 새 마지막 날에는 숙소가 없습니다. */
    RouteContent withPlacesOf(RouteContent request) {
        List<Day> merged = new ArrayList<>();
        int size = request.days.size();
        for (int i = 0; i < size; i++) {
            List<Stop> chosen = request.days.get(i).stops().getOrDefault(RoutePlace.FIRST_PLAN, List.of());
            merged.add((i < days.size() ? days.get(i) : Day.empty()).withChosen(chosen, i == size - 1));
        }
        return new RouteContent(merged);
    }

    /** 숙소와 다른 안까지 포함한 Google 장소 ID */
    List<String> placeIds() {
        return days.stream()
                .flatMap(day -> Stream.concat(Stream.ofNullable(day.lodging()),
                        day.stops().values().stream().flatMap(List::stream).map(Stop::spot)))
                .map(Spot::placeId).filter(Objects::nonNull).toList();
    }

    /** 장소 ID와 순서 말고 저장할 값이 있는지 */
    boolean hasDetails() {
        return days.stream().anyMatch(day -> !day.isPlain()
                || !Set.of(RoutePlace.FIRST_PLAN).containsAll(day.stops().keySet())
                || day.stops().values().stream().flatMap(List::stream)
                        .anyMatch(stop -> !stop.equals(new Stop(new Spot(stop.spot().placeId(), null), null, false, null, null))));
    }

    // ---------------------------------------------------------------- 요청 검사

    private static Day day(RouteDayDto<LodgingRequest, SimplePlaceDto> sent, List<Stop> chosen, boolean last) {
        require(sent != null, "날짜별 정보가 비어 있습니다.");
        requireTime(sent.startTime());
        requireTime(sent.endTime());
        Spot lodging = null;
        if (sent.lodging() != null) {
            require(!last, "마지막 날에는 숙소를 지정할 수 없습니다.");
            lodging = spot(sent.lodging().placeId(), sent.lodging().custom());
        }
        String plan = sent.plan() == null ? RoutePlace.FIRST_PLAN : sent.plan();
        SortedMap<String, List<Stop>> stops = new TreeMap<>();
        stops.put(plan, chosen);
        for (var other : orEmpty(sent.otherPlans())) {
            require(other != null && other.plan() != null, "다른 안의 정보가 비어 있습니다.");
            require(stops.put(other.plan(), stops(orEmpty(other.places()))) == null, "같은 글자의 안이 두 개 있습니다.");
        }
        require(PLANS.containsAll(stops.keySet()), "안은 A, B, C만 쓸 수 있습니다.");
        List<Stop> spare = stops(orEmpty(sent.spare()));
        if (!spare.isEmpty()) {
            stops.put(RoutePlace.SPARE, spare);
        }
        return new Day(sent.startTime(), sent.endTime(), lodging, plan, stops);
    }

    private static List<Stop> stops(List<SimplePlaceDto> places) {
        require(places != null, "장소 목록이 비어 있는 날이 있습니다.");
        List<Stop> stops = new ArrayList<>();
        for (int i = 0; i < places.size(); i++) {
            SimplePlaceDto place = places.get(i);
            require(place != null, "장소 정보가 비어 있습니다.");
            requireMinutes(place.getStayMin(), "머무는 시간");
            requireTravel(place.getTravel());
            requireTravel(place.getReturnTravel());
            require(place.getReturnTravel() == null || i == places.size() - 1, "숙소로 돌아가는 이동은 마지막 장소에만 넣을 수 있습니다.");
            stops.add(new Stop(spot(place.getPlaceId(), place.getCustom()), place.getStayMin(), place.isOptional(),
                    place.getTravel(), place.getReturnTravel()));
        }
        return stops;
    }

    private static Spot spot(String placeId, CustomPlace custom) {
        boolean google = placeId != null && !placeId.isBlank();
        require(google != (custom != null), "장소마다 Google 장소 ID와 직접 찍은 장소 중 하나만 있어야 합니다.");
        if (google) {
            require(placeId.length() <= MAX_PLACE_ID, "장소 ID가 너무 깁니다.");
            return new Spot(placeId, null);
        }
        require(custom.name() != null && !custom.name().isBlank() && custom.name().length() <= MAX_NAME,
                "직접 찍은 장소의 이름은 1~" + MAX_NAME + "자여야 합니다.");
        require(isWithin(custom.lat(), 90) && isWithin(custom.lng(), 180), "직접 찍은 장소의 위치가 올바르지 않습니다.");
        return new Spot(null, custom);
    }

    private static Spot spot(Place place, CustomPlace custom) {
        return new Spot(place == null ? null : place.getGooglePlaceId(), custom);
    }

    /** NaN도 거절합니다. */
    private static boolean isWithin(Double value, int limit) {
        return value != null && Math.abs(value) <= limit;
    }

    private static void requireTravel(Travel travel) {
        if (travel == null) {
            return;
        }
        require(travel.mode() != null && MODES.contains(travel.mode()), "이동 수단이 올바르지 않습니다.");
        requireMinutes(travel.min(), "이동 시간");
        require(travel.source() == null || SOURCES.contains(travel.source()), "이동 시간의 출처가 올바르지 않습니다.");
        require((travel.min() == null) == (travel.source() == null), "이동 시간과 출처는 함께 있어야 합니다.");
    }

    private static void requireMinutes(Integer minutes, String name) {
        require(minutes == null || minutes >= 0 && minutes <= DAY_MINUTES, name + "은 0~" + DAY_MINUTES + "분이어야 합니다.");
    }

    private static void requireTime(String time) {
        require(time == null || TIME.matcher(time).matches(), "시각은 09:00처럼 적어야 합니다.");
    }

    private static void require(boolean valid, String message) {
        if (!valid) {
            throw new CustomException(message, "INVALID_REQUEST");
        }
    }

    private static <T> List<T> orEmpty(List<T> list) {
        return list == null ? List.of() : list;
    }

    private static SortedMap<String, List<Stop>> emptyPlans(String plans) {
        SortedMap<String, List<Stop>> stops = new TreeMap<>();
        for (String plan : plans.split("")) {
            stops.put(plan, new ArrayList<>());
        }
        return stops;
    }
}
