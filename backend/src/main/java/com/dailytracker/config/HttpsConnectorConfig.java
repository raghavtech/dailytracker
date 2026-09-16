package com.dailytracker.config;

import org.apache.catalina.connector.Connector;
import org.apache.coyote.http11.Http11NioProtocol;
import org.apache.tomcat.util.net.SSLHostConfig;
import org.apache.tomcat.util.net.SSLHostConfigCertificate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.stereotype.Component;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Serves the app over HTTPS on a second port, next to plain HTTP on 8080.
 *
 * Browsers only allow the microphone and speech recognition on secure pages, and
 * {@code http://localhost} is the only plain-HTTP origin that counts. So opening the
 * app from another computer at {@code http://<this-machine>:8080} loses voice; the
 * same app at {@code https://<this-machine>:8443} keeps it. start.sh creates a
 * self-signed keystore on first run; the connector is skipped when there is none.
 */
@Component
public class HttpsConnectorConfig implements WebServerFactoryCustomizer<TomcatServletWebServerFactory> {

    private static final Logger log = LoggerFactory.getLogger(HttpsConnectorConfig.class);

    @Value("${dailytracker.https.port:8443}")
    private int port;

    @Value("${dailytracker.https.keystore:}")
    private String keystore;

    @Value("${dailytracker.https.keystore-password:}")
    private String password;

    @Override
    public void customize(TomcatServletWebServerFactory factory) {
        if (keystore.isBlank() || !Files.isRegularFile(Path.of(keystore))) {
            log.info("HTTPS disabled: no keystore at '{}'", keystore);
            return;
        }
        SSLHostConfig ssl = new SSLHostConfig();
        SSLHostConfigCertificate cert = new SSLHostConfigCertificate(ssl, SSLHostConfigCertificate.Type.UNDEFINED);
        cert.setCertificateKeystoreFile(Path.of(keystore).toAbsolutePath().toString());
        cert.setCertificateKeystorePassword(password);
        cert.setCertificateKeystoreType("PKCS12");
        ssl.addCertificate(cert);

        Connector connector = new Connector(Http11NioProtocol.class.getName());
        connector.setScheme("https");
        connector.setSecure(true);
        connector.setPort(port);
        connector.setProperty("SSLEnabled", "true");
        connector.addSslHostConfig(ssl);
        factory.addAdditionalTomcatConnectors(connector);
        log.info("HTTPS enabled on port {}", port);
    }
}
