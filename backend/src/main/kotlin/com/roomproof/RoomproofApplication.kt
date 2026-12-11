package com.roomproof

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.scheduling.annotation.EnableScheduling

@SpringBootApplication
@EnableScheduling
class RoomproofApplication

fun main(args: Array<String>) {
    runApplication<RoomproofApplication>(*args)
}
