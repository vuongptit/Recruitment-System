package com.recruitment.application.client;

import com.recruitment.application.api.ApiResponse;
import com.recruitment.application.api.BusinessException;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@Component
public class InterviewClient {
    private static final String COMPLETED_STATUS = "COMPLETED";
    private static final String PASS_CONCLUSION = "PASS";

    private final RestClient restClient;

    public InterviewClient(
        RestClient.Builder builder,
        @Value("${INTERVIEW_SERVICE_URL:http://interview-service:8080}")
        String baseUrl
    ) {
        this.restClient = builder.baseUrl(baseUrl).build();
    }

    /**
     * Verifies via interview-service that the application has at least one
     * completed interview whose submitted feedback conclusion is {@code PASS}.
     */
    public void ensureInterviewPassed(UUID applicationId, String authorization) {
        InterviewPage page = fetchCompletedInterviews(applicationId, authorization);
        if (page == null || page.items() == null || page.items().isEmpty()) {
            throw interviewNotPassed();
        }
        for (InterviewSummary item : page.items()) {
            if (
                item != null &&
                item.id() != null &&
                COMPLETED_STATUS.equalsIgnoreCase(item.status()) &&
                hasPassFeedback(item.id(), authorization)
            ) {
                return;
            }
        }
        throw interviewNotPassed();
    }

    private InterviewPage fetchCompletedInterviews(
        UUID applicationId,
        String authorization
    ) {
        try {
            ApiResponse<InterviewPage> response = restClient.get()
                .uri(uriBuilder -> uriBuilder
                    .path("/interviews")
                    .queryParam("applicationId", applicationId)
                    .queryParam("status", COMPLETED_STATUS)
                    .queryParam("limit", 50)
                    .build())
                .header(HttpHeaders.AUTHORIZATION, authorization)
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
            if (response == null || response.data() == null) {
                throw unavailable();
            }
            return response.data();
        } catch (HttpClientErrorException exception) {
            if (
                exception.getStatusCode() == HttpStatus.FORBIDDEN ||
                exception.getStatusCode() == HttpStatus.UNAUTHORIZED
            ) {
                throw denied();
            }
            if (exception.getStatusCode() == HttpStatus.NOT_FOUND) {
                return new InterviewPage(List.of());
            }
            throw unavailable();
        } catch (BusinessException exception) {
            throw exception;
        } catch (RestClientException exception) {
            throw unavailable();
        }
    }

    private boolean hasPassFeedback(UUID interviewId, String authorization) {
        try {
            ApiResponse<InterviewFeedbackSummary> response = restClient.get()
                .uri("/interviews/{id}/feedback", interviewId)
                .header(HttpHeaders.AUTHORIZATION, authorization)
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
            return (
                response != null &&
                response.data() != null &&
                PASS_CONCLUSION.equalsIgnoreCase(response.data().conclusion())
            );
        } catch (HttpClientErrorException exception) {
            if (exception.getStatusCode() == HttpStatus.NOT_FOUND) {
                return false;
            }
            if (
                exception.getStatusCode() == HttpStatus.FORBIDDEN ||
                exception.getStatusCode() == HttpStatus.UNAUTHORIZED
            ) {
                throw denied();
            }
            throw unavailable();
        } catch (RestClientException exception) {
            throw unavailable();
        }
    }

    private BusinessException interviewNotPassed() {
        return new BusinessException(
            "INTERVIEW_NOT_PASSED",
            "Application must have a completed interview evaluated as PASS before sending an offer",
            HttpStatus.CONFLICT
        );
    }

    private BusinessException denied() {
        return new BusinessException(
            "APPLICATION_ACCESS_DENIED",
            "Recruiter cannot verify interview state for this application",
            HttpStatus.FORBIDDEN
        );
    }

    private BusinessException unavailable() {
        return new BusinessException(
            "INTERVIEW_SERVICE_UNAVAILABLE",
            "Cannot verify interview result",
            HttpStatus.SERVICE_UNAVAILABLE
        );
    }

    public record InterviewPage(List<InterviewSummary> items) {}

    public record InterviewSummary(UUID id, String status) {}

    public record InterviewFeedbackSummary(UUID id, String conclusion) {}
}
