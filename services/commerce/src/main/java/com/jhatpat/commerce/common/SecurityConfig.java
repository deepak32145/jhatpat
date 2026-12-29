package com.jhatpat.commerce.common;

import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;
import tools.jackson.databind.json.JsonMapper;

@Configuration
class SecurityConfig {
    private static final String API = "/api/commerce";

    @Bean
    SecurityFilterChain security(HttpSecurity http, JsonMapper json) throws Exception {
        return http
                // Requests carry a bearer token rather than a cookie, so there is nothing for CSRF to ride on.
                .csrf(c -> c.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers("/actuator/health/**", "/actuator/prometheus").permitAll()
                        .requestMatchers(HttpMethod.GET, API + "/stores/**", API + "/categories", API + "/places").permitAll()
                        .requestMatchers(HttpMethod.POST, API + "/quotes", API + "/payments/webhook").permitAll()
                        .requestMatchers(API + "/admin/**").hasRole("ADMIN")
                        .requestMatchers(API + "/rider/**").hasRole("RIDER")
                        .requestMatchers(API + "/**").authenticated()
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o
                        .jwt(j -> j.jwtAuthenticationConverter(roles()))
                        .authenticationEntryPoint((req, res, e) ->
                                write(json, res, 401, new ApiError("UNAUTHORIZED", "Please sign in again."))))
                .exceptionHandling(e -> e.accessDeniedHandler((req, res, x) ->
                        write(json, res, 403, new ApiError("FORBIDDEN", "You do not have access to this."))))
                .build();
    }

    private static JwtAuthenticationConverter roles() {
        var converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(
                jwt -> List.of(new SimpleGrantedAuthority("ROLE_" + jwt.getClaimAsString("role"))));
        return converter;
    }

    private static void write(JsonMapper json, HttpServletResponse res, int status, ApiError body) throws IOException {
        res.setStatus(status);
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        json.writeValue(res.getOutputStream(), body);
    }
}
