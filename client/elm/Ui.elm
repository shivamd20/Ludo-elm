module Ui exposing (Icon(..), ago, button, duration, icon, iconButton, linkButton, notice, pawn, segmented)

import Game exposing (Color)
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick)
import Svg
import Svg.Attributes as S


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


ago : Int -> Int -> String
ago now then_ =
    let
        minutes =
            (now - then_) // 60000

        unit n name =
            String.fromInt n
                ++ " "
                ++ name
                ++ (if n == 1 then
                        " ago"

                    else
                        "s ago"
                   )
    in
    if minutes < 1 then
        "just now"

    else if minutes < 60 then
        unit minutes "minute"

    else if minutes < 60 * 24 then
        unit (minutes // 60) "hour"

    else
        unit (minutes // (60 * 24)) "day"


duration : Int -> String
duration ms =
    let
        seconds =
            ms // 1000
    in
    if seconds < 60 then
        String.fromInt seconds ++ " sec"

    else
        String.fromInt (seconds // 60) ++ " min"
