package com.example.project.ai.domain;

public enum AiJobStatus {
    PENDING, RUNNING, DONE, FAILED;

    public boolean isActive() {
        return this == PENDING || this == RUNNING;
    }
}
