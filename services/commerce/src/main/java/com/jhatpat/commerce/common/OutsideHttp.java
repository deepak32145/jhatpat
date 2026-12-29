package com.jhatpat.commerce.common;

import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/** Clients for services on the internet. */
public final class OutsideHttp {
    private OutsideHttp() {}

    public static RestClient.Builder client(Duration connect, Duration read) {
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(connect).build());
        factory.setReadTimeout(read);
        // Some servers answer Java's offer of compression with data that Java cannot unpack.
        factory.enableCompression(false);
        return RestClient.builder().requestFactory(factory);
    }
}
