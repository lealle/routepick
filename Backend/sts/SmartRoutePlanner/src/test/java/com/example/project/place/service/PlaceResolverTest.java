package com.example.project.place.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import com.example.project.global.exception.PlaceApiException;
import com.example.project.place.domain.Place;
import com.example.project.place.dto.PlaceRequestDto;

@ExtendWith(MockitoExtension.class)
class PlaceResolverTest {

    @Mock private PlaceService placeService;
    @Mock private GooglePlacesClient googlePlacesClient;
    @InjectMocks private PlaceResolver placeResolver;

    private static Place place(String googleId) {
        Place p = new Place();
        p.setGooglePlaceId(googleId);
        p.setName(googleId + "-name");
        return p;
    }

    private static PlaceRequestDto dto(String googleId, double lat, double lng) {
        PlaceRequestDto d = new PlaceRequestDto();
        d.setGooglePlaceId(googleId);
        d.setLat(lat);
        d.setLng(lng);
        return d;
    }

    @Test
    void DB에_있는_장소는_Google을_부르지_않는다() {
        when(placeService.findByGooglePlaceIds(Set.of("a", "b"))).thenReturn(List.of(place("a"), place("b")));

        Map<String, Place> result = placeResolver.resolveAll(List.of("a", "b"));

        assertThat(result).containsOnlyKeys("a", "b");
        verify(googlePlacesClient, never()).fetchPlaceDetails(any());
    }

    @Test
    void 같은_장소가_여러_번_나와도_Google은_한_번만_부른다() {
        when(placeService.findByGooglePlaceIds(Set.of("a", "new"))).thenReturn(List.of(place("a")));
        PlaceRequestDto fetched = dto("new", 37.5, 127.0);
        when(googlePlacesClient.fetchPlaceDetails("new")).thenReturn(fetched);
        when(placeService.savePlace(fetched)).thenReturn(place("new"));

        Map<String, Place> result = placeResolver.resolveAll(List.of("a", "new", "new", "a"));

        assertThat(result).containsOnlyKeys("a", "new");
        verify(googlePlacesClient, times(1)).fetchPlaceDetails("new");
        verify(placeService, times(1)).savePlace(fetched);
    }

    @Test
    void 좌표가_없는_응답은_저장하지_않는다() {
        when(placeService.findByGooglePlaceIds(Set.of("x"))).thenReturn(List.of());
        when(googlePlacesClient.fetchPlaceDetails("x")).thenReturn(dto("x", 0, 0));

        assertThatThrownBy(() -> placeResolver.resolveAll(List.of("x"))).isInstanceOf(PlaceApiException.class);
        verify(placeService, never()).savePlace(any());
    }

    @Test
    void 동시에_먼저_저장된_장소가_있으면_그_줄을_다시_읽어_쓴다() {
        PlaceRequestDto fetched = dto("new", 37.5, 127.0);
        Place savedByOther = place("new");
        when(placeService.findByGooglePlaceIds(Set.of("new")))
                .thenReturn(List.of())               // 처음 조회: 아직 없음
                .thenReturn(List.of(savedByOther));  // 유니크 제약에 걸린 뒤 다시 조회
        when(googlePlacesClient.fetchPlaceDetails("new")).thenReturn(fetched);
        when(placeService.savePlace(fetched)).thenThrow(new DataIntegrityViolationException("uk_place_google_place_id"));

        Map<String, Place> result = placeResolver.resolveAll(List.of("new"));

        assertThat(result.get("new")).isSameAs(savedByOther);
    }

    @Test
    void 유니크_제약에_걸렸는데_다시_읽어도_없으면_원래_예외를_던진다() {
        PlaceRequestDto fetched = dto("new", 37.5, 127.0);
        when(placeService.findByGooglePlaceIds(Set.of("new"))).thenReturn(List.of());
        when(googlePlacesClient.fetchPlaceDetails("new")).thenReturn(fetched);
        when(placeService.savePlace(fetched)).thenThrow(new DataIntegrityViolationException("other"));

        assertThatThrownBy(() -> placeResolver.resolveAll(List.of("new")))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void 빈_placeId는_거절한다() {
        assertThatThrownBy(() -> placeResolver.resolveAll(List.of(" "))).isInstanceOf(IllegalArgumentException.class);
    }
}
