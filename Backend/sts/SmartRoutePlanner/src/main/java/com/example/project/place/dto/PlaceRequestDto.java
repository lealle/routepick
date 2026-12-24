package com.example.project.place.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class PlaceRequestDto {

    @NotBlank(message = "장소 ID가 비어 있습니다.")
    @Size(max = 255, message = "장소 ID가 너무 깁니다.")
    private String googlePlaceId;
}
