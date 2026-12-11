// 오류 응답: RFC 9457 ProblemDetail에 화면이 번역할 code를 붙인다.
package com.roomproof.api

import com.roomproof.app.NotFoundException
import com.roomproof.app.RefusedException
import com.roomproof.store.ConcurrentUpdateException
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice

@RestControllerAdvice
class ApiErrors {
    @ExceptionHandler
    fun notFound(e: NotFoundException) = problem(HttpStatus.NOT_FOUND, "not-found", e.message)

    /** 지금 상태에서는 할 수 없는 행동 (예: 이미 승인된 작업 승인) */
    @ExceptionHandler
    fun refused(e: RefusedException) = problem(HttpStatus.CONFLICT, e.refusal.code, e.message)

    /** 다른 사람이 먼저 같은 작업을 바꿨다. 화면은 최신 상태를 보여 주고 다시 시도하게 한다 */
    @ExceptionHandler
    fun conflict(e: ConcurrentUpdateException) = problem(HttpStatus.CONFLICT, "conflict", e.message)

    @ExceptionHandler
    fun badRequest(e: BadRequestException) = problem(HttpStatus.BAD_REQUEST, "bad-request", e.message)

    private fun problem(status: HttpStatus, code: String, detail: String?): ProblemDetail =
        ProblemDetail.forStatusAndDetail(status, detail ?: status.reasonPhrase).apply { setProperty("code", code) }
}
