package com.recruitment.application.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withResourceNotFound;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.recruitment.application.api.BusinessException;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class InterviewClientTest {
    private static final String BASE_URL = "http://interview-service:8080";
    private static final String AUTHORIZATION = "Bearer recruiter-token";

    private MockRestServiceServer server;
    private InterviewClient client;

    private final UUID applicationId = UUID.fromString(
        "10000000-0000-4000-8000-000000000001"
    );
    private final UUID interviewId = UUID.fromString(
        "20000000-0000-4000-8000-000000000002"
    );

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        client = new InterviewClient(builder, BASE_URL);
    }

    @Test
    void passesWhenCompletedInterviewHasPassFeedback() {
        server.expect(requestTo(
            BASE_URL + "/interviews?applicationId=" + applicationId + "&status=COMPLETED&limit=50"
        ))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.AUTHORIZATION, AUTHORIZATION))
            .andRespond(withSuccess(
                """
                {"data":{"items":[{"id":"%s","status":"COMPLETED"}]}}
                """.formatted(interviewId),
                MediaType.APPLICATION_JSON
            ));
        server.expect(requestTo(BASE_URL + "/interviews/" + interviewId + "/feedback"))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.AUTHORIZATION, AUTHORIZATION))
            .andRespond(withSuccess(
                """
                {"data":{"id":"30000000-0000-4000-8000-000000000003","conclusion":"PASS"}}
                """,
                MediaType.APPLICATION_JSON
            ));

        assertThatCode(() -> client.ensureInterviewPassed(applicationId, AUTHORIZATION))
            .doesNotThrowAnyException();
        server.verify();
    }

    @Test
    void rejectsWhenNoCompletedInterviewExists() {
        server.expect(requestTo(
            BASE_URL + "/interviews?applicationId=" + applicationId + "&status=COMPLETED&limit=50"
        ))
            .andRespond(withSuccess(
                """
                {"data":{"items":[]}}
                """,
                MediaType.APPLICATION_JSON
            ));

        assertThatThrownBy(() -> client.ensureInterviewPassed(applicationId, AUTHORIZATION))
            .isInstanceOfSatisfying(BusinessException.class, exception -> {
                assertThat(exception.code()).isEqualTo("INTERVIEW_NOT_PASSED");
                assertThat(exception.status()).isEqualTo(HttpStatus.CONFLICT);
            });
        server.verify();
    }

    @Test
    void rejectsWhenCompletedInterviewHasFailOrMissingFeedback() {
        server.expect(requestTo(
            BASE_URL + "/interviews?applicationId=" + applicationId + "&status=COMPLETED&limit=50"
        ))
            .andRespond(withSuccess(
                """
                {"data":{"items":[{"id":"%s","status":"COMPLETED"}]}}
                """.formatted(interviewId),
                MediaType.APPLICATION_JSON
            ));
        server.expect(requestTo(BASE_URL + "/interviews/" + interviewId + "/feedback"))
            .andRespond(withResourceNotFound());

        assertThatThrownBy(() -> client.ensureInterviewPassed(applicationId, AUTHORIZATION))
            .isInstanceOfSatisfying(BusinessException.class, exception -> {
                assertThat(exception.code()).isEqualTo("INTERVIEW_NOT_PASSED");
                assertThat(exception.status()).isEqualTo(HttpStatus.CONFLICT);
            });
        server.verify();
    }

    @Test
    void failsClosedWhenInterviewServiceIsUnavailable() {
        server.expect(requestTo(
            BASE_URL + "/interviews?applicationId=" + applicationId + "&status=COMPLETED&limit=50"
        ))
            .andRespond(withServerError());

        assertThatThrownBy(() -> client.ensureInterviewPassed(applicationId, AUTHORIZATION))
            .isInstanceOfSatisfying(BusinessException.class, exception -> {
                assertThat(exception.code()).isEqualTo("INTERVIEW_SERVICE_UNAVAILABLE");
                assertThat(exception.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
            });
        server.verify();
    }
}
