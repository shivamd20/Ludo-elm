module Ui exposing (Icon(..), ago, button, duration, icon, iconButton, lamp, lampCount, linkButton, notice, pawn, portrait, segmented, sheet)

import Family exposing (Face)
import Game exposing (Color)
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick)
import Svg
import Svg.Attributes as S
import Words exposing (Lang, pick)


type Icon
    = Back
    | Sound
    | Muted
    | Share
    | Play
    | Pause
    | Next
    | Previous
    | Smile
    | Chat
    | People
    | Globe
    | Close


icon : Icon -> Html msg
icon which =
    let
        stroke d =
            Svg.path [ S.d d ] []
    in
    Svg.svg
        [ S.viewBox "0 0 24 24"
        , S.class "icon"
        , S.fill "none"
        , S.stroke "currentColor"
        , S.strokeWidth "2.2"
        , S.strokeLinecap "round"
        , S.strokeLinejoin "round"
        , A.attribute "aria-hidden" "true"
        ]
        (List.map stroke
            (case which of
                Back ->
                    [ "M15 5l-7 7 7 7" ]

                Sound ->
                    [ "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z", "M15.5 9a4 4 0 010 6", "M18 6.5a8 8 0 010 11" ]

                Muted ->
                    [ "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z", "M16 9.5l5 5", "M21 9.5l-5 5" ]

                Share ->
                    [ "M12 15V4", "M8 7.5L12 3.5l4 4", "M5 12.5V20h14v-7.5" ]

                Play ->
                    [ "M8 5.5v13l10.5-6.5z" ]

                Pause ->
                    [ "M8.5 6v12", "M15.5 6v12" ]

                Next ->
                    [ "M9 5l7 7-7 7" ]

                Previous ->
                    [ "M15 5l-7 7 7 7" ]

                Smile ->
                    [ "M12 21a9 9 0 100-18 9 9 0 000 18z", "M8.5 14.5a4.5 4.5 0 007 0", "M9 9.5v.01", "M15 9.5v.01" ]

                Chat ->
                    [ "M20.5 11.500a8.500 8.500 0 01-12.600 7.400L3.500 20.500l1.600-4.300A8.500 8.500 0 1120.500 11.500z", "M9 10.500h.01", "M12.500 10.500h.01", "M16 10.500h.01" ]

                People ->
                    [ "M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7z", "M2.500 20a6.500 6.500 0 0113 0", "M16 4.300a3.500 3.500 0 010 6.500", "M18 14.300a6.500 6.500 0 013.500 5.700" ]

                Globe ->
                    [ "M12 21a9 9 0 100-18 9 9 0 000 18z", "M3 12h18", "M12 3c5 5.500 5 12.500 0 18", "M12 3c-5 5.500-5 12.500 0 18" ]

                Close ->
                    [ "M6 6l12 12", "M18 6L6 18" ]
            )
        )


button : { label : String, class : String, onPress : Maybe msg } -> Html msg
button { label, class, onPress } =
    Html.button
        (A.type_ "button"
            :: A.class ("button " ++ class)
            :: (case onPress of
                    Just msg ->
                        [ onClick msg ]

                    Nothing ->
                        [ A.disabled True ]
               )
        )
        [ text label ]


linkButton : { label : String, class : String, href : String } -> Html msg
linkButton { label, class, href } =
    Html.a [ A.class ("button " ++ class), A.href href ] [ text label ]


iconButton : { label : String, icon : Icon, onPress : msg } -> Html msg
iconButton config =
    Html.button
        [ A.type_ "button"
        , A.class "icon-button"
        , A.title config.label
        , A.attribute "aria-label" config.label
        , onClick config.onPress
        ]
        [ icon config.icon ]


{-| One choice out of a few.
-}
segmented : { label : String, options : List ( a, String ), selected : a, onSelect : a -> msg } -> Html msg
segmented config =
    Html.div [ A.class "segmented", A.attribute "role" "group", A.attribute "aria-label" config.label ]
        (List.map
            (\( value, label ) ->
                Html.button
                    [ A.type_ "button"
                    , A.attribute "aria-pressed"
                        (if value == config.selected then
                            "true"

                         else
                            "false"
                        )
                    , onClick (config.onSelect value)
                    ]
                    [ text label ]
            )
            config.options
        )


pawn : Maybe Color -> Html msg
pawn color =
    Svg.svg [ S.viewBox "0 0 24 30", S.class ("pawn " ++ Game.colorClass color), A.attribute "aria-hidden" "true" ]
        [ Svg.path [ S.d "M12 1.5a5.6 5.6 0 013.3 10.1c.5 4.6 2 7.700 4.700 10.400.9.9 1.200 1.900 1.200 3.200 0 1.900-1.300 3.300-3.200 3.300H6c-1.900 0-3.200-1.400-3.200-3.300 0-1.300.3-2.300 1.200-3.200 2.700-2.700 4.200-5.800 4.700-10.400A5.600 5.600 0 0112 1.500z" ] [] ]


notice : String -> List (Html msg) -> Html msg
notice title body =
    Html.section [ A.class "panel notice" ] (Html.h2 [] [ text title ] :: body)


{-| A sheet over the page. Tapping outside closes it.
-}
sheet : { onClose : msg, closeLabel : String } -> List (Html msg) -> Html msg
sheet config body =
    Html.div [ A.class "overlay" ]
        [ Html.button [ A.type_ "button", A.class "backdrop", A.attribute "aria-label" config.closeLabel, onClick config.onClose ] []
        , Html.section [ A.class "panel notice", A.attribute "role" "dialog" ] body
        ]


portrait : Face -> Html msg
portrait face =
    Html.img [ A.class "portrait", A.src (Family.picture face), A.alt "" ] []


{-| A clay lamp.
-}
lamp : Html msg
lamp =
    Svg.svg [ S.viewBox "0 0 32 32", S.class "lamp", A.attribute "aria-hidden" "true" ]
        [ Svg.path [ S.class "flame", S.d "M16 2c4 5 5.500 8 5.500 11a5.500 5.500 0 01-11 0C10.500 10 12 7 16 2z" ] []
        , Svg.path [ S.class "bowl", S.d "M3 18h26c-1 7-6 11-13 11S4 25 3 18z" ] []
        ]


lampCount : Int -> Html msg
lampCount n =
    Html.span [ A.class "lamp-count" ] [ lamp, text (String.fromInt n) ]


ago : Lang -> Int -> Int -> String
ago lang now then_ =
    let
        w =
            pick lang

        minutes =
            (now - then_) // 60000

        unit n hindi one many =
            String.fromInt n
                ++ " "
                ++ w hindi
                    (if n == 1 then
                        one

                     else
                        many
                    )
                ++ w " पहले" " ago"
    in
    if minutes < 1 then
        w "अभी-अभी" "just now"

    else if minutes < 60 then
        unit minutes "मिनट" "minute" "minutes"

    else if minutes < 60 * 24 then
        unit (minutes // 60) "घंटे" "hour" "hours"

    else
        unit (minutes // (60 * 24)) "दिन" "day" "days"


duration : Lang -> Int -> String
duration lang ms =
    let
        seconds =
            ms // 1000
    in
    if seconds < 60 then
        String.fromInt seconds ++ pick lang " सेकंड" " sec"

    else
        String.fromInt (seconds // 60) ++ pick lang " मिनट" " min"
