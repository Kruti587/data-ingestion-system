package com.ingest.config;

import com.ingest.web.AuthController;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Requires an authenticated session for all /api/** endpoints except auth, health, and sample. */
@Configuration
public class AuthConfig implements WebMvcConfigurer {
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
                HttpSession session = req.getSession(false);
                if (session != null && session.getAttribute(AuthController.SESSION_USER) != null) {
                    return true;
                }
                res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                res.setContentType("application/json");
                res.getWriter().write("{\"error\":\"Authentication required\"}");
                return false;
            }
        })
        .addPathPatterns("/api/**")
        .excludePathPatterns("/api/auth/**", "/api/health", "/api/sample/**");
    }
}
