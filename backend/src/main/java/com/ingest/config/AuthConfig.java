package com.ingest.config;

import com.ingest.web.AuthController;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Enforces session authentication and ADMIN role checks on protected endpoints. */
@Configuration
public class AuthConfig implements WebMvcConfigurer {
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
                HttpSession session = req.getSession(false);
                if (session == null || session.getAttribute(AuthController.SESSION_USER) == null) {
                    res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    res.setContentType("application/json");
                    res.getWriter().write("{\"error\":\"Authentication required\"}");
                    return false;
                }
                String role = String.valueOf(session.getAttribute(AuthController.SESSION_ROLE));
                String path = req.getRequestURI();
                String method = req.getMethod();
                boolean adminOnly = ("DELETE".equals(method) && ("/api/data".equals(path) || "/api/data/columns".equals(path) || path.startsWith("/api/jobs/") || path.startsWith("/api/data/records/")))
                        || ("PUT".equals(method) && path.startsWith("/api/data/records/"))
                        || path.startsWith("/api/audit");
                if (adminOnly && !"ADMIN".equalsIgnoreCase(role)) {
                    res.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    res.setContentType("application/json");
                    res.getWriter().write("{\"error\":\"Admin role required for this action\"}");
                    return false;
                }
                return true;
            }
        })
        .addPathPatterns("/api/**")
        .excludePathPatterns("/api/auth/**", "/api/health", "/api/sample/**");
    }
}
