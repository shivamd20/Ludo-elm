module Blessing exposing (nth, today)

{-| A saying a day from Dadaji. All are common proverbs.
-}

import Task exposing (Task)
import Time
import Words exposing (Lang, pick)


{-| The day where the player is, as "2026-12-31".
-}
today : Task x String
today =
    Task.map2
        (\zone now ->
            String.join "-"
                [ String.fromInt (Time.toYear zone now)
                , String.padLeft 2 '0' (String.fromInt (month (Time.toMonth zone now)))
                , String.padLeft 2 '0' (String.fromInt (Time.toDay zone now))
                ]
        )
        Time.here
        Time.now


month : Time.Month -> Int
month m =
    case m of
        Time.Jan ->
            1

        Time.Feb ->
            2

        Time.Mar ->
            3

        Time.Apr ->
            4

        Time.May ->
            5

        Time.Jun ->
            6

        Time.Jul ->
            7

        Time.Aug ->
            8

        Time.Sep ->
            9

        Time.Oct ->
            10

        Time.Nov ->
            11

        Time.Dec ->
            12


nth : Lang -> Int -> String
nth lang n =
    sayings
        |> List.drop (modBy (List.length sayings) n)
        |> List.head
        |> Maybe.map (\( hindi, english ) -> pick lang hindi english)
        |> Maybe.withDefault ""


sayings : List ( String, String )
sayings =
    [ ( "बूँद-बूँद से घड़ा भरता है।", "Drop by drop, the pot fills." )
    , ( "सब्र का फल मीठा होता है।", "The fruit of patience is sweet." )
    , ( "जहाँ चाह, वहाँ राह।", "Where there is a will, there is a way." )
    , ( "एकता में बल है।", "There is strength in unity." )
    , ( "देर आए, दुरुस्त आए।", "Better late than never." )
    , ( "कर भला तो हो भला।", "Do good, and good will come to you." )
    , ( "मन चंगा तो कठौती में गंगा।", "To a pure heart, even a small tub of water is the Ganga." )
    , ( "जान है तो जहान है।", "Health first. The world comes after." )
    , ( "मन के हारे हार है, मन के जीते जीत।", "Defeat and victory both begin in the mind." )
    , ( "नेकी कर, दरिया में डाल।", "Do a good deed, then let the river take it." )
    , ( "मेहनत का फल मीठा होता है।", "The fruit of hard work is sweet." )
    , ( "हँसी सबसे अच्छी दवा है।", "Laughter is the best medicine." )
    , ( "दूर के ढोल सुहावने लगते हैं।", "Drums sound sweeter from far away." )
    , ( "अंत भला तो सब भला।", "All is well that ends well." )
    ]
