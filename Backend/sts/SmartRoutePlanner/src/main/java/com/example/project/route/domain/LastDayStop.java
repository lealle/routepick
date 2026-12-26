package com.example.project.route.domain;

import java.time.LocalTime;
import java.util.List;

/**
 * 마지막 날에 고른 안의 장소 하나와, 그날의 끝을 아는 데 필요한 값.
 *
 * @param startTime    그날 시작 시각(HH:mm)
 * @param endTime      그날 돌아갈 시각(HH:mm). 적지 않았으면 null
 * @param startLodging 전날 밤 숙소가 있으면 1, 없으면 0. 없으면 첫 장소까지의 이동을 세지 않습니다.
 */
public record LastDayStop(Long routeId, int dayIndex, Integer stayMin, String travelSource, Integer travelMin,
                          String startTime, String endTime, int startLodging) {

    private static final int DAY_MINUTES = 24 * 60;

    /**
     * 직접 적은 값만으로 아는 하루의 끝(그날 0시부터 센 분). 모르면 null. 화면의 lib/dayTime.js writtenEnd와 같은 기준입니다.
     * 이동과 머무는 시간을 모두 적었으면 그 합이고, 하나라도 비었으면 적어 둔 돌아갈 시각입니다.
     *
     * @param stops 하루의 장소를 방문 순서대로. 하나 이상이고 모두 시작 시각이 있어야 합니다.
     */
    public static Integer endMinute(List<LastDayStop> stops) {
        LastDayStop first = stops.get(0);
        int start = minuteOf(first.startTime);
        int end = start;
        for (LastDayStop stop : stops) {
            boolean hasTravel = stop != first || first.startLodging == 1;
            if (stop.stayMin == null || hasTravel && !(stop.travelMin != null && "manual".equals(stop.travelSource))) {
                return first.writtenReturn(start);
            }
            end += stop.stayMin + (hasTravel ? stop.travelMin : 0);
        }
        return end;
    }

    private Integer writtenReturn(int start) {
        if (endTime == null) {
            return null;
        }
        int end = minuteOf(endTime);
        return end < start ? end + DAY_MINUTES : end;
    }

    private static int minuteOf(String time) {
        return LocalTime.parse(time).toSecondOfDay() / 60;
    }
}
