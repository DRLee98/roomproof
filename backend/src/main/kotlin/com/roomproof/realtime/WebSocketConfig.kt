// STOMP over WebSocket. 화면은 /ws로 연결해 두 가지를 차례로 구독한다.
//   1) /topic/branches/{branchId}      바뀐 객실 이벤트 (계속)
//   2) /app/branches/{branchId}/board  전체 상태 (한 번 답하고 끝)
// 받은 순서를 지키게 해 두어서(preserveReceiveOrder) 1의 구독이 등록된 뒤에 2가 전체 상태를 읽는다.
// 그래서 전체 상태와 이벤트 사이에 빠지는 변경이 없다. 쓰기는 REST로 한다.
package com.roomproof.realtime

import org.springframework.beans.factory.DisposableBean
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Configuration
import org.springframework.messaging.simp.config.MessageBrokerRegistry
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler
import org.springframework.web.servlet.config.annotation.CorsRegistry
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker
import org.springframework.web.socket.config.annotation.StompEndpointRegistry
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer

@Configuration
@EnableWebSocketMessageBroker
class WebSocketConfig(@Value("\${roomproof.allowed-origins}") private val allowedOrigins: List<String>) :
    WebSocketMessageBrokerConfigurer, DisposableBean {
    private val heartbeat = ThreadPoolTaskScheduler().apply {
        poolSize = 1
        setThreadNamePrefix("ws-heartbeat-")
        initialize()
    }

    override fun registerStompEndpoints(registry: StompEndpointRegistry) {
        registry.addEndpoint("/ws").setAllowedOriginPatterns(*allowedOrigins.toTypedArray())
        registry.setPreserveReceiveOrder(true)
    }

    override fun configureMessageBroker(registry: MessageBrokerRegistry) {
        // 10초 하트비트: 와이파이가 끊긴 휴대폰처럼 조용히 죽은 연결을 양쪽이 알아챈다
        registry.enableSimpleBroker("/topic").setHeartbeatValue(longArrayOf(10_000, 10_000)).setTaskScheduler(heartbeat)
        registry.setApplicationDestinationPrefixes("/app")
        registry.setPreservePublishOrder(true) // 한 연결로 나가는 메시지도 보낸 순서대로
    }

    override fun destroy() = heartbeat.shutdown()
}

/** 프런트엔드가 프록시 없이 API를 부를 때(배포 도메인이 다를 때)를 위한 CORS */
@Configuration
class CorsConfig(@Value("\${roomproof.allowed-origins}") private val allowedOrigins: List<String>) : WebMvcConfigurer {
    override fun addCorsMappings(registry: CorsRegistry) {
        registry.addMapping("/api/**").allowedOriginPatterns(*allowedOrigins.toTypedArray()).allowedMethods("GET", "POST")
    }
}
